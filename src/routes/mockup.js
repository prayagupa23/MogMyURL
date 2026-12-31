import { Router, json } from 'express';
import { captureWebsite, renderPng, validScene } from '../mockup.js';
import { reserveWorker } from '../utils/worker.js';

export const mockupRouter = Router();

function job(action) {
  return async (req,res) => {
    res.set('Cache-Control','no-store');
    const release = reserveWorker();
    if (!release) return res.status(409).json({error:'A mockup is already processing. Try again in a moment.'});
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(),45000);
    res.on('close', () => { if (!res.writableEnded) controller.abort(); });
    try {
      await action(req.body, res, controller.signal);
    } catch (error) {
      if (res.destroyed || res.headersSent) return;
      const message = controller.signal.aborted ? 'Processing timed out. Please try again.'
        : error.message.includes("Executable doesn't exist") ? 'Install Chromium with npx playwright install chromium.'
        : req.path === '/capture' ? 'Could not capture this site. Check the public URL or upload a screenshot.'
        : 'Could not render this PNG. Try a different image or retry.';
      res.status(422).json({error:message});
    } finally {
      release();
      clearTimeout(timeout);
    }
  };
}

mockupRouter.post('/capture', json({limit:'16kb'}), job(async (body,res,signal) => {
  if (typeof body?.url !== 'string' || !body.url || body.url.length > 2048) {
    return res.status(400).json({error:'Enter a public website URL up to 2048 characters.'});
  }
  const images = await captureWebsite(body.url, signal);
  res.json({images});
}));

mockupRouter.post('/export', json({limit:'36mb'}), job(async (body,res,signal) => {
  if (!validScene(body)) return res.status(400).json({error:'Invalid scene or image.'});
  const png = await renderPng(body,signal);
  res.type('png').attachment('MogMyURL.png').send(png);
}));

mockupRouter.use((error,req,res,next) => {
  if (error.type === 'entity.too.large') return res.status(413).json({error:'This image is too large to export. Choose a smaller file.'});
  if (error.type === 'entity.parse.failed') return res.status(400).json({error:'Invalid request.'});
  next(error);
});
