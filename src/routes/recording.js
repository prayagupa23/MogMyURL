import { Router } from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { recordWebsite } from '../recorder/record.js';
import { validateUrl } from '../utils/validateUrl.js';
import { reserveWorker } from '../utils/worker.js';

const projectRoot = fileURLToPath(new URL('../../', import.meta.url));
const outputDirectory = path.join(projectRoot, 'output');
const tempDirectory = path.join(outputDirectory, 'temp');
const jobs = new Map();

export const recordingRouter = Router();

recordingRouter.post('/record', async (request, response, next) => {
  let release;
  try {
    if (!(release = reserveWorker())) {
      response.status(409).json({ error: 'A recording is already in progress. Please wait for it to finish.' });
      return;
    }
    if (typeof request.body?.url !== 'string' || request.body.url.length > 2048) {
      release();
      response.status(400).json({ error: 'Enter a website URL no longer than 2048 characters.' });
      return;
    }

    const url = await validateUrl(request.body.url.trim());
    const id = crypto.randomUUID();
    const outputPath = path.join(outputDirectory, `${id}.mp4`);
    const job = { id, status: 'running', stage: 'starting', message: 'Starting your recording…' };
    jobs.set(id, job);
    response.status(202).json({ id });

    void (async () => {
      try {
        await fs.mkdir(tempDirectory, { recursive: true });
        await recordWebsite(url, outputPath, (progress) => Object.assign(job, progress));
        job.status = 'complete';
      } catch (error) {
        job.status = 'failed';
        job.error = error.message || 'The recording could not be completed.';
        await fs.rm(outputPath, { force: true }).catch((cleanupError) => {
          console.error('Could not remove incomplete MP4:', cleanupError.message);
        });
      } finally {
        await fs.rm(tempDirectory, { recursive: true, force: true }).catch((error) => {
          console.error('Could not clean recording temporary files:', error.message);
        });
        release();
      }
    })();
  } catch (error) {
    release?.();
    if (error.message.startsWith('Enter a valid') || error.message.startsWith('Only public') ||
        error.message.startsWith('Local and private') || error.message.startsWith('This website')) {
      response.status(400).json({ error: error.message });
      return;
    }
    next(error);
  }
});

recordingRouter.get('/record/:id', (request, response) => {
  const job = jobs.get(request.params.id);
  if (!job) {
    response.status(404).json({ error: 'Recording not found.' });
    return;
  }
  response.json(job);
});

recordingRouter.get('/recordings/:filename', async (request, response, next) => {
  if (!/^[\da-f-]{36}\.mp4$/i.test(request.params.filename)) {
    response.status(404).json({ error: 'Recording not found.' });
    return;
  }
  const filePath = path.join(outputDirectory, request.params.filename);
  try {
    await fs.access(filePath);
    response.download(filePath, 'mogmyurl-recording.mp4');
  } catch (error) {
    if (error.code === 'ENOENT') {
      response.status(404).json({ error: 'Recording not found.' });
      return;
    }
    next(error);
  }
});
