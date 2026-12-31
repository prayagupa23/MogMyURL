import { spawn } from 'node:child_process';
import { pipeline } from 'node:stream/promises';

export async function encode(args, signal, frames, onFrame) {
  signal?.throwIfAborted();
  const child = spawn('ffmpeg', ['-loglevel','error','-y',...(onFrame ? ['-progress','pipe:1'] : []),...args], {
    stdio:[frames ? 'pipe' : 'ignore',onFrame ? 'pipe' : 'ignore','pipe'], windowsHide:true,
  });
  const stop = () => child.kill();
  signal?.addEventListener('abort',stop,{once:true});
  let log = '';
  child.stdout?.on('data',chunk => {
    const match = /frame=(\d+)/.exec(chunk);
    if (match) onFrame(Number(match[1]));
  });
  child.stderr.setEncoding('utf8');
  child.stderr.on('data',chunk => { log = (log + chunk).slice(-1200); });
  const complete = new Promise((resolve,reject) => {
    child.on('error',error => reject(error.code === 'ENOENT'
      ? new Error('FFmpeg was not found. Install FFmpeg and add it to your PATH.') : error));
    child.on('close',code => code === 0 ? resolve() : reject(new Error('FFmpeg failed. ' + log)));
  });
  try {
    await Promise.all([complete, frames && pipeline(frames,child.stdin,{signal})]);
  } catch (error) {
    if (error.code === 'EPIPE') await complete;
    throw error;
  } finally {
    stop();
    await complete.catch(() => {});
    signal?.removeEventListener('abort',stop);
  }
}

export function convertToMp4(inputPath, outputPath, { width, height, fps }) {
  return encode([
    '-i',inputPath,
    '-vf',`scale=${width}:${height}:force_original_aspect_ratio=decrease,pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2,fps=${fps},format=yuv420p`,
    '-c:v','libx264','-preset','veryfast','-crf','22','-movflags','+faststart',outputPath,
  ]);
}

export function encodeFrames(frames, output, fps, signal, webm) {
  const threads = String(Math.max(1, Number(process.env.FFMPEG_THREADS) || 4));
  const codec = webm
    ? ['-c:v','libvpx-vp9','-deadline','realtime','-cpu-used','5','-row-mt','1','-b:v','0','-crf','20']
    : ['-c:v','libx264','-preset','veryfast','-crf','14','-movflags','+faststart'];
  return encode([
    '-f','image2pipe','-framerate',String(fps),'-c:v','mjpeg','-i','pipe:0',
    '-an','-pix_fmt','yuv420p','-threads',threads,'-g','30',...codec,output,
  ],signal,frames);
}

export function filmstrip(input,output,seconds,signal) {
  return encode(['-i',input,'-vf',`fps=18/${seconds},scale=144:88,tile=18x1`,
    '-frames:v','1','-q:v','3',output],signal);
}
