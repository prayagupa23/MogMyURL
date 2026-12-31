import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { recordingRouter } from './routes/recording.js';
import { mockupRouter } from './routes/mockup.js';
import { createShowcaseRouter } from './routes/showcase.js';

const projectRoot = fileURLToPath(new URL('../', import.meta.url));
const app = express();
const port = Number(process.env.PORT) || 3000;
const host = process.env.HOST || '127.0.0.1';

app.disable('x-powered-by');
app.use('/api', mockupRouter);
app.use(express.json({ limit: '4kb' }));
app.use('/api/showcases', createShowcaseRouter());
app.use('/api', recordingRouter);
app.use(express.static(path.join(projectRoot, 'public')));
app.use((error, request, response, next) => {
  console.error('Request failed:', error.message);
  if (response.headersSent) {
    next(error);
    return;
  }
  response.status(500).json({ error: 'Something went wrong. Please try again.' });
});

app.listen(port, host, () => {
  console.log(`MogMyURL is running at http://${host}:${port}`);
});
