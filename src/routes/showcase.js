import { Router } from 'express';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateUrl } from '../utils/validateUrl.js';
import { reserveWorker } from '../utils/worker.js';
import { validScene } from '../mockup.js';
import { recordShowcase } from '../recorder/showcase.js';
import { composeVideo } from '../composition.js';
import { importRecording, maxUpload, receiveRecording } from '../recorder/upload.js';
import { compatibleDevice } from '../../public/finishes.js';

const storage = fileURLToPath(new URL('../../output/showcases/',import.meta.url));
const lifetime = 24*60*60*1000;
const validId = id => /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(id);
const files = {
  record:['laptop.mp4','phone.mp4','laptop.webm','phone.webm','recording.mp4','recording.webm','timeline.jpg'],
  export:['showcase.mp4'],
};
const modes = [10,20,40,'full'];

function failure(error,job,signal) {
  if (signal.aborted) return signal.reason.name === 'TimeoutError'
    ? 'Processing timed out. Please retry.' : 'Cancelled';
  if (error.message.includes("Executable doesn't exist")) return 'Install Chromium with npx playwright install chromium.';
  if (error.message.startsWith('FFmpeg was not found')) return error.message;
  if (job.stage === 'Preparing recording') return error.code === 'ENOENT'
    ? 'Install FFprobe alongside FFmpeg.' : 'Choose a playable MP4, MOV or WebM between 0.5 seconds and 5 minutes, up to 4K.';
  if (job.stage === 'Validating URL') return error.message;
  if (job.kind === 'export') return 'Could not render the MP4. Check FFmpeg and available disk space, then retry.';
  if (job.stage === 'Processing video' || error.message.startsWith('FFmpeg')) return 'Could not encode the recording. Check FFmpeg and available disk space.';
  return 'Could not record this site. Check that the page loads publicly, then retry or replace the URL.';
}

export function createShowcaseRouter({root=storage,validate=validateUrl} = {}) {
  const router = Router();
  let active;
  const folder = id => path.join(root,id);
  async function save(job) {
    const temp = path.join(folder(job.id),'job.tmp');
    await fs.writeFile(temp,JSON.stringify(job));
    await fs.rename(temp,path.join(folder(job.id),'job.json'));
  }
  async function read(id) {
    if (!validId(id)) return null;
    if (active?.job.id === id) return {...active.job,status:'running'};
    try {
      return JSON.parse(await fs.readFile(path.join(folder(id),'job.json'),'utf8'));
    } catch { return null; }
  }
  async function discardMedia(job) {
    await Promise.all([...files[job.kind],'input.video','artwork.png','mask.png','background.png'].map(name => fs.rm(path.join(folder(job.id),name),{force:true})));
  }

  // A manifest survives restarts. Running jobs cannot resume a browser session.
  async function sweep() {
    await fs.mkdir(root,{recursive:true});
    for (const entry of await fs.readdir(root,{withFileTypes:true})) {
      const id = entry.name;
      if (!entry.isDirectory() || !validId(id) || active?.job.id === id || active?.source === id) continue;
      const job = await read(id);
      if (!job || Date.now()-job.created > lifetime) {
        await fs.rm(folder(id),{recursive:true,force:true});
      } else if (job.status === 'running') {
        await discardMedia(job);
        await save({...job,status:'failed',error:'The server restarted. Please retry.'});
      }
    }
  }
  const clean = () => sweep().catch(error => console.error('Showcase cleanup failed',error.message));
  const ready = clean();
  setInterval(clean,60*60*1000).unref();

  router.use(async (req,res,next) => {
    res.set('Cache-Control','no-store');
    await ready;
    next();
  });

  async function start(res,kind,work,{source,upload,timeout=180000}={}) {
    const release = reserveWorker();
    if (!release) return res.status(409).json({error:'Another job is processing. Wait for it to finish, then retry.'});
    const job = {id:randomUUID(),created:Date.now(),kind,status:'running',progress:1,
      stage:upload ? 'Preparing recording' : kind === 'record' ? 'Validating URL' : 'Preparing composition'};
    const controller = new AbortController();
    const signal = AbortSignal.any([controller.signal,AbortSignal.timeout(timeout)]);
    const progress = (stage,value) => Object.assign(job,{stage,progress:Math.max(value,job.progress)});
    const dir = folder(job.id);
    let finish;
    const finished = new Promise(resolve => { finish = resolve; });
    active = {job,controller,source,finished};
    try {
      await fs.mkdir(dir,{recursive:true});
      await save(job);
      if (upload) await receiveRecording(upload,dir,signal);
      res.status(202).json(job);
      Object.assign(job,await work(dir,signal,progress));
      signal.throwIfAborted();
      progress(kind === 'record' ? 'Recording ready' : 'MP4 ready',100);
      job.status = 'complete';
    } catch (error) {
      if (kind === 'export' && !signal.aborted) console.error('Showcase export failed:',error.message);
      job.error = failure(error,job,signal);
      job.status = controller.signal.aborted ? 'cancelled' : 'failed';
      controller.abort();
      await discardMedia(job).catch(() => {});
      if (!res.headersSent) res.status(500).json({error:'Could not create the job. Check available disk space.'});
    } finally {
      await save(job).catch(error => console.error('Could not save job',error.message));
      active = null;
      release();
      finish();
    }
  }

  router.post('/',(req,res) => {
    const raw = req.body?.url;
    const mode = req.body?.mode ?? 20;
    const format = req.body?.format === 'webm' ? 'webm' : 'mp4';
    if (!modes.includes(mode)) return res.status(400).json({error:'Choose 10s, 20s, 40s or Full site.'});
    if (typeof raw !== 'string' || !raw.trim() || raw.length > 2048) {
      return res.status(400).json({error:'Enter a public URL up to 2048 characters.'});
    }
    return start(res,'record',async (dir,signal,progress) => {
      const input = raw.trim();
      const url = await validate(/^[a-z]+:\/\//i.test(input) ? input : 'https://'+input);
      return recordShowcase(url.href,dir,signal,progress,validate,{mode,format});
    },{timeout:mode === 'full' ? 900000 : 180000});
  });

  router.post('/upload',(req,res) => {
    if (!req.is(['video/mp4','video/webm','video/quicktime'])) return res.status(415).json({error:'Choose an MP4, MOV or WebM.'});
    if (Number(req.headers['content-length']) > maxUpload) return res.status(413).json({error:'Choose a recording under 250 MB.'});
    const format = req.query.format === 'webm' ? 'webm' : 'mp4';
    return start(res,'record',(dir,signal,progress) =>
      importRecording(dir,signal,progress,format,!!req.is('video/webm')),{upload:req,timeout:600000});
  });

  router.post('/:id/export',async (req,res) => {
    const source = await read(req.params.id);
    if (source?.kind !== 'record' || source.status !== 'complete') {
      return res.status(404).json({error:'Recording unavailable or expired. Record the site again.'});
    }
    if (!compatibleDevice(source,req.body?.device)) {
      return res.status(400).json({error:'Choose a device matching the uploaded video orientation.'});
    }
    // A disabled duration control or a rounded timeline value must not prevent
    // exporting a valid clip. The stored source owns the exact frame count.
    const state = {...req.body,sample:0,fraction:0,duration:source.duration};
    if (!source.duration || !validScene(state) || state.images || state.motion === 'scroll') {
      return res.status(400).json({error:'Invalid showcase settings.'});
    }
    if (req.body.duration !== undefined && (!Number.isFinite(req.body.duration) ||
        Math.abs(req.body.duration-source.duration) > .5)) {
      return res.status(400).json({error:'The recording duration has changed. Reload the source and retry.'});
    }
    return start(res,'export',(dir,signal,progress) =>
      composeVideo(folder(source.id),dir,state,signal,progress,source),{source:source.id,timeout:Math.max(240000,source.duration*10000)});
  });

  router.get('/:id',async (req,res) => {
    const job = await read(req.params.id);
    if (!job) return res.status(404).json({error:'Job not found or expired. Please retry.'});
    res.json(job);
  });
  router.delete('/:id',async (req,res) => {
    if (active?.job.id === req.params.id) {
      active.controller.abort();
      await active.finished;
    }
    res.sendStatus(204);
  });
  router.get('/:id/:name',async (req,res) => {
    const job = await read(req.params.id);
    const {name} = req.params;
    if (job?.status !== 'complete' || !files[job.kind].includes(name)) return res.sendStatus(404);
    if (job.kind === 'record' && name !== 'timeline.jpg' && path.extname(name) !== '.'+(job.format || 'webm')) return res.sendStatus(404);
    if (job.kind === 'export') {
      const suggested = req.query.name;
      res.attachment(typeof suggested === 'string' && /^[a-z0-9.-]{1,180}\.mp4$/i.test(suggested)
        ? suggested : 'MogMyURL-showcase.mp4');
    }
    res.sendFile(path.join(folder(job.id),name));
  });
  return router;
}
