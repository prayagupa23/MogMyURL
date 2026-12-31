import fs from 'node:fs/promises';
import { createWriteStream } from 'node:fs';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { encode, filmstrip } from '../utils/ffmpeg.js';

export const maxUpload = 250*1024*1024;

export function receiveRecording(req,dir,signal) {
  let bytes = 0;
  return pipeline(req,async function* (data) {
    for await (const chunk of data) {
      bytes += chunk.length;
      if (bytes > maxUpload) throw new Error('Recording exceeds 250 MB.');
      yield chunk;
    }
  },createWriteStream(path.join(dir,'input.video'),{flags:'wx'}),{signal});
}

export async function importRecording(dir,signal,progress,format,webm) {
  const input = path.join(dir,'input.video');
  const output = path.join(dir,'recording.'+format);
  // Restrict demuxing to actual uploaded video containers, never playlists.
  const options = ['-protocol_whitelist','file','-f',webm ? 'matroska' : 'mov'];
  try {
    const {stdout} = await promisify(execFile)('ffprobe',['-v','error',...options,
      '-select_streams','v:0','-show_entries','stream=width,height,duration:format=duration',
      '-of','json',input],{windowsHide:true,signal,timeout:15000});
    const data = JSON.parse(stdout);
    const track = data.streams[0];
    const length = Number(track?.duration || data.format?.duration);
    if (!track || !Number.isFinite(length) || length < .5 || length > 300 ||
        !track.width || !track.height || track.width*track.height > 4096*2160) {
      throw new Error('Unsupported video');
    }
    const duration = Math.round(length*30)/30;
    const codec = format === 'mp4' ? ['-c:v','libx264','-crf','14','-preset','veryfast','-movflags','+faststart']
      : ['-c:v','libvpx-vp9','-deadline','realtime','-cpu-used','5','-b:v','0','-crf','20'];
    progress('Preparing recording',6);
    await encode([...options,'-i',input,'-map','0:v:0','-map_metadata','-1','-an','-sn',
      '-vf',"fps=30,scale='trunc(iw*min(1,if(sar,sar,1))/2)*2':'trunc(ih/max(1,sar)/2)*2',setsar=1",
      '-frames:v',String(Math.round(duration*30)),
      '-pix_fmt','yuv420p','-g','30',...codec,output],signal,null,
      n => progress('Preparing recording',Math.min(92,6+Math.floor(86*n/(duration*30)))));
    await filmstrip(output,path.join(dir,'timeline.jpg'),duration,signal);
    // FFmpeg applies the phone's rotation metadata during conversion. Inspect
    // those display pixels, since the input may store portrait footage sideways.
    const probe = await promisify(execFile)('ffprobe',['-v','error','-select_streams','v:0',
      '-show_entries','stream=width,height','-of','json',output],{windowsHide:true,signal,timeout:15000});
    const {width,height} = JSON.parse(probe.stdout).streams[0];
    return {duration,upload:true,format,portrait:height>width,square:height===width,width,height};
  } finally {
    await fs.rm(input,{force:true});
  }
}
