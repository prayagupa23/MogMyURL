import path from 'node:path';
import fs from 'node:fs/promises';
import { renderScene } from './mockup.js';
import { encode } from './utils/ffmpeg.js';
import { entrances, entranceSeconds } from '../public/finishes.js';

const fps = 30;
const baseScale = 1.12;

// Two renders of the actual CSS frame give us its opacity over the screens.
// This preserves the bezels, camera cutouts, reflections and overlapping shadows.
async function artwork(state,file,signal) {
  const neutral = {...state,sample:0,x:0,y:0,angle:0,scale:baseScale*100,motion:'still',entrance:'none',fraction:0};
  return renderScene(neutral,signal,async page => {
    if (state.gradient) {
      // Keep the backdrop stationary as the camera moves. The silhouette
      // restores shadow opacity after filling the transparent screen cutouts.
      await page.addStyleTag({content:'.scene{visibility:hidden!important;display:none!important}'})
        .then(async style => {
          await page.screenshot({path:path.join(path.dirname(file),'background.png')});
          await style.evaluate(el => el.remove());
        });
      await page.addStyleTag({content:'html,body,.canvas{background:transparent!important}'});
    }
    const geometry = await page.evaluate(() => {
      const screens = [];
      for (const el of document.querySelectorAll('.screen')) {
        const clip = document.createElement('div');
        clip.className = 'clip';
        clip.style.background = 'black';
        el.replaceChildren(clip);
        if (getComputedStyle(el).visibility !== 'visible') continue;
        const {x,y,right,bottom} = el.getBoundingClientRect();
        screens.push({x:Math.floor(x),y:Math.floor(y),
          w:Math.ceil(right)-Math.floor(x),h:Math.ceil(bottom)-Math.floor(y),
          name:el.closest('.phone') ? 'phone' : 'laptop'});
      }
      return {screens,width:innerWidth,height:innerHeight,scene:document.querySelector('.scene').offsetWidth};
    });
    const shot = async () => (await page.screenshot({type:'png',omitBackground:!!state.gradient})).toString('base64');
    const black = await shot();
    if (state.gradient) await fs.writeFile(path.join(path.dirname(file),'mask.png'),Buffer.from(black,'base64'));
    await page.locator('.clip').evaluateAll(nodes => nodes.forEach(el => el.style.background = 'white'));
    const plate = await page.evaluate(async images => {
      const canvas = document.createElement('canvas');
      canvas.width = innerWidth;
      canvas.height = innerHeight;
      const ctx = canvas.getContext('2d',{willReadFrequently:true});
      const pixels = [];
      for (const data of images) {
        const image = new Image();
        image.src = 'data:image/png;base64,'+data;
        await image.decode();
        ctx.drawImage(image,0,0);
        pixels.push(ctx.getImageData(0,0,innerWidth,innerHeight));
      }
      const [dark,light] = pixels;
      for (let i=0;i<dark.data.length;i+=4) {
        const alpha = 255-light.data[i]+dark.data[i];
        if (alpha >= 255) continue;
        dark.data[i+3] = alpha;
        if (alpha) for (let j=i;j<i+3;j++) dark.data[j] *= 255/alpha;
      }
      ctx.putImageData(dark,0,0);
      return canvas.toDataURL().split(',')[1];
    },[black,await shot()]);
    await fs.writeFile(file,Buffer.from(plate,'base64'));
    return geometry;
  },true);
}

// Project the four corners through the same perspective, local translation,
// scale and rotation as camera() in the editor. Subpixel sampling avoids
// stepping by whole pixels during slow moves.
function transform(state,{width,height,scene},count) {
  const entry = entrances[state.entrance || 'none'];
  const linear = '(on/'+(fps*entranceSeconds(state.duration))+')';
  // min(linear,1) without commas in the FFmpeg filter expression.
  const u = '((1+'+linear+'-abs(1-'+linear+'))/2)';
  const amount = '((1-'+u+')^2*cos(2.35*'+u+'))';
  const shift = n => n ? '(('+n+')*'+amount+')' : '0';
  const t = '(PI*on/'+count+')';
  const ease = '((1-cos('+t+'))/2)';
  const zoom = {push:'.12*'+ease,pull:'.12*(1-'+ease+')',drift:'.05',orbit:'.08*sin('+t+')',still:'0'}[state.motion];
  const turn = '('+shift(entry.turn*Math.PI/180)+(state.motion === 'orbit' ? '+('+ease+'-.5)*22*PI/180' : '')+')';
  const pan = '('+shift(entry.x*scene)+(state.motion === 'drift' ? '+('+ease+'-.5)*.12*'+scene : '')+')';
  const angle = state.angle*Math.PI/180;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const fields = [];
  for (let i=0;i<4;i++) {
    const x = (i%2 ? 1 : -1)*width/(2*baseScale);
    const y = (i<2 ? -1 : 1)*height/(2*baseScale);
    const dx = '('+x+'*cos('+turn+')+'+pan+')';
    const dy = '('+y+'+'+shift(entry.y*scene/1.86)+')';
    const factor = '('+state.scale/100+'*(1+'+zoom+'+'+shift(entry.zoom)+')/(1+('+x+')*sin('+turn+')/'+(1.45*width)+'))';
    fields.push('x'+i+'='+width*(.5+state.x/100)+'+'+factor+'*('+dx+'*('+cos+')-'+dy+'*('+sin+'))');
    fields.push('y'+i+'='+height*(.5+state.y/100)+'+'+factor+'*('+dx+'*('+sin+')+'+dy+'*('+cos+'))');
  }
  return 'perspective=sense=destination:eval=frame:interpolation=cubic:'+fields.join(':');
}

export async function composeVideo(source,dir,state,signal,progress,recording) {
  progress('Preparing composition',4);
  const file = path.join(dir,'artwork.png');
  try {
    const geometry = await artwork(state,file,signal);
    const {width,height,screens} = geometry;
    const count = Math.round(fps*state.duration);
    const args = [];
    const filters = ['color=c=black:s='+width+'x'+height+':r='+fps+',format=yuv444p[bg0]'];
    for (const [i,{name,x,y,w,h}] of screens.entries()) {
      const stem = recording.upload ? 'recording' : name;
      args.push('-i',path.join(source,stem+'.'+recording.format));
      filters.push('['+i+':v]setpts=PTS-STARTPTS'+
        ',fps='+fps+',scale='+w+':'+h+':force_original_aspect_ratio=increase:flags=lanczos,crop='+w+':'+h+
        ',setsar=1,format=yuv444p[screen'+i+']');
      filters.push('[bg'+i+'][screen'+i+']overlay='+x+':'+y+':format=yuv444[bg'+(i+1)+']');
    }
    args.push('-i',file);
    const n = screens.length;
    const layers = '[bg'+n+']['+n+':v]overlay=format=yuv444';
    const projection = transform(state,geometry,count);
    if (state.gradient) {
      args.push('-i',path.join(dir,'mask.png'),'-i',path.join(dir,'background.png'));
      filters.push(layers+'[devices]','['+(n+1)+':v]alphaextract[mask]',
        '[devices][mask]alphamerge,format=yuva444p,'+projection+'[moving]',
        '['+(n+2)+':v]loop=loop=-1:size=1:start=0,setpts=N/('+fps+'*TB),fps='+fps+'[paper]',
        '[paper][moving]overlay=format=yuv444,format=yuv420p[out]');
    } else {
      filters.push(layers+','+projection+',format=yuv420p[out]');
    }
    progress('Rendering showcase',8);
    await encode([...args,'-filter_complex_threads','6','-filter_complex',filters.join(';'),
      '-map','[out]','-frames:v',String(count),'-an','-c:v','libx264','-preset','veryfast',
      '-crf','16','-movflags','+faststart',path.join(dir,'showcase.mp4')],signal,null,
      n => progress('Rendering showcase',Math.min(99,8+Math.floor(91*n/count))));
  } finally {
    await Promise.all(['artwork.png','mask.png','background.png'].map(name =>
      fs.rm(path.join(dir,name),{force:true})));
  }
}
