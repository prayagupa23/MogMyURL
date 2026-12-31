import assert from 'node:assert/strict';
import { once } from 'node:events';
import http from 'node:http';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import { recordWebsite } from '../src/recorder/record.js';
import { validateUrl } from '../src/utils/validateUrl.js';

test('rejects local and non-HTTP destinations', async () => {
  await assert.rejects(validateUrl('http://127.0.0.1/'), /private network/i);
  await assert.rejects(validateUrl('file:///etc/passwd'), /Only public HTTP and HTTPS/);
});

test('records a local multi-page fixture into one playable MP4', async () => {
  const server = http.createServer((request, response) => {
    const secondPage = request.url === '/second';
    const page = secondPage
      ? '<h1>Second page</h1><a href="/">Home</a>'
      : '<h1>First page</h1><a href="/second">Second page</a>';
    response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    response.end(`<!doctype html><html><head><title>Fixture</title></head><body style="font:48px sans-serif"><main style="height:1400px;background:linear-gradient(#d5f09b,#8cb7d8)">${page}</main></body></html>`);
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'mogmyurl-test-'));
  const outputPath = path.join(tempDir, 'fixture.mp4');
  const progress = [];
  const allowFixtureHost = async (raw) => {
    const url = new URL(raw);
    if (url.hostname !== '127.0.0.1') return validateUrl(raw);
    return url;
  };

  try {
    await recordWebsite(new URL(`http://127.0.0.1:${address.port}/`), outputPath, (update) => progress.push(update.message), {
      validateDestination: allowFixtureHost,
    });
    const stats = await fs.stat(outputPath);
    assert.ok(stats.size > 1000, 'MP4 should contain encoded video data');
    assert.ok(progress.includes('Recording page 2 of 2'), 'both pages should be captured in sequence');
    const playbackCheck = spawnSync('ffmpeg', ['-v', 'error', '-i', outputPath, '-f', 'null', '-'], { encoding: 'utf8' });
    assert.equal(playbackCheck.status, 0, playbackCheck.stderr);
  } finally {
    server.close();
    await fs.rm(tempDir, { recursive: true, force: true });
  }
});
