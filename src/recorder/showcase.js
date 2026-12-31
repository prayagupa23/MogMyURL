import path from 'node:path';
import { PassThrough } from 'node:stream';
import { once } from 'node:events';
import { openWebsite, settle, withBrowser } from '../mockup.js';
import { encodeFrames, filmstrip } from '../utils/ffmpeg.js';
import { collectInternalLinks, normalizeUrl } from './discover.js';

const fps = 30;
const maxSeconds = 300;
const layouts = [
  {name:'laptop',width:1440,height:876,scale:1},
  {name:'phone',width:390,height:842,scale:2},
];

async function prepare(page) {
  await page.addStyleTag({content:`
    html,body,* { scroll-behavior:auto!important; scroll-snap-type:none!important;
      scrollbar-width:none!important; cursor:none!important; caret-color:transparent!important }
    ::-webkit-scrollbar, #onetrust-consent-sdk, #cookie-banner, .cookie-banner, #cookie-law-info-bar,
    #CybotCookiebotDialog, #CybotCookiebotDialogBodyUnderlay, .cc-window, #cookiescript_injected,
    #didomi-host, [data-testid="cookie-banner"] { display:none!important }
  `}).catch(() => {});
  await page.evaluate(() => {
    window.scrollTo(0,0);
    for (const image of [...document.images].slice(0,60)) {
      if (image.loading === 'lazy' && image.getBoundingClientRect().top < innerHeight*5) image.loading = 'eager';
    }
  });
  await settle(page);
  await page.waitForFunction(() =>
    ![...document.querySelectorAll('#preloader,.preloader,.loading-screen,[aria-busy="true"]')]
      .some(el => el.getBoundingClientRect().height >= innerHeight*.8 && +getComputedStyle(el).opacity > .1),
    null,{timeout:3500}).catch(() => {});
  // A canvas app can finish loading the DOM before its textures and shaders.
  if (await page.locator('canvas').count()) {
    await page.waitForLoadState('networkidle',{timeout:4000}).catch(() => {});
    await page.waitForTimeout(2400);
  }
  const target = await page.evaluateHandle(() => {
    const root = document.scrollingElement;
    if (root.scrollHeight > innerHeight+10) return root;
    return [...document.querySelectorAll('main,section,div,article')]
      .filter(el => el.clientHeight > innerHeight*.55 && el.clientWidth > innerWidth*.55 &&
        el.scrollHeight > el.clientHeight+50 && /scroll|auto/.test(getComputedStyle(el).overflowY))
      .sort((a,b) => b.clientHeight-a.clientHeight)[0] || root;
  });
  const screens = await target.evaluate(el => {
    el.scrollTop = 0;
    return Math.max(0,el.scrollHeight/Math.max(1,el.clientHeight)-1);
  });
  return {page,target,screens};
}

// Run on the page's animation clock. A short acceleration ramp keeps the
// speed nearly constant even on a very tall page. Re-measure lazy content.
function scrollPage(el,{seconds,full}) {
  const height = el.clientHeight;
  const distance = () => Math.max(0,el.scrollHeight-height);
  const maxTravel = full ? Infinity : height*seconds*.38;
  const initial = Math.min(distance(),maxTravel);
  const hero = Math.min(1.6,seconds*.16);
  const end = Math.min(1.3,seconds*.13);
  const section = [...el.querySelectorAll('section,article,h2')]
    .map(node => node.getBoundingClientRect().top-height*.08)
    .filter(top => top > .32*initial && top < .68*initial)
    .sort((a,b) => Math.abs(a-initial/2)-Math.abs(b-initial/2))[0];
  const split = initial > height*1.3 && section && seconds <= 20;
  const travel = seconds-hero-end-(split ? .65 : 0);
  const first = split ? travel*section/initial : travel;
  function ease(t) {
    const u = Math.max(0,Math.min(t,1));
    const ramp = Math.min(.22,.8/travel);
    if (u < ramp) return u*u/(2*ramp*(1-ramp));
    if (u > 1-ramp) return 1-(1-u)**2/(2*ramp*(1-ramp));
    return (u-ramp/2)/(1-ramp);
  }
  const start = performance.now();
  return new Promise(resolve => {
    function step(now) {
      const elapsed = (now-start)/1000;
      const t = elapsed-hero;
      const limit = Math.min(distance(),maxTravel);
      const y = split ? section*ease(t/first)+(limit-section)*ease((t-first-.65)/(travel-first))
        : limit*ease(t/travel);
      el.scrollTo({top:y,behavior:'instant'});
      if (elapsed < seconds) requestAnimationFrame(step);
      else resolve();
    }
    requestAnimationFrame(step);
  });
}

// Map incoming compositor timestamps to the nearest output frame. Repeat
// pixels for genuine holds and feed the encoder while the page is moving.
async function record({page,target},view,seconds,full,stream,signal) {
  const count = fps*seconds;
  let previous, start, written = 0;
  const size = {width:view.width*view.scale,height:view.height*view.scale};
  const pending = [];
  let bytes = 0;
  function queue(data,until) {
    if (!data || until <= written) return;
    pending.push({data,n:until-written});
    written = until;
    bytes += data.length;
    drain();
  }
  let blocked = false;
  function drain() {
    if (blocked || stream.destroyed) return;
    while (pending.length) {
      const item = pending[0];
      const more = stream.write(item.data);
      if (!--item.n) { bytes -= item.data.length; pending.shift(); }
      if (!more) {
        blocked = true;
        stream.once('drain',() => { blocked = false; drain(); });
        break;
      }
    }
  }
  let overflow = false;
  await page.screencast.start({size,quality:95,fps,onFrame:({timestamp,data}) => {
    if (overflow || stream.destroyed) return;
    if (bytes > 96*1024*1024) { overflow = true; return; }
    start ??= timestamp;
    const frame = Math.min(count,Math.round((timestamp-start)*fps/1000));
    queue(previous,frame);
    previous = data;
  }});
  try {
    await target.evaluate(scrollPage,{seconds,full});
  } finally {
    await page.screencast.stop().catch(() => {});
  }
  if (!previous || overflow) throw new Error('Could not capture frames');
  queue(previous,count);
  while (blocked && !stream.destroyed) await once(stream,'drain',{signal});
  signal.throwIfAborted();
  if (stream.destroyed) throw new Error('Video encoder stopped');
}

export async function recordShowcase(url,dir,signal,progress,validate,{mode,format}) {
  const full = mode === 'full';
  const streams = layouts.map(() => new PassThrough({highWaterMark:2**20}));
  const outputs = layouts.map(view => path.join(dir,view.name+'.'+format));
  const encoders = streams.map((stream,i) =>
    encodeFrames(stream,outputs[i],fps,signal,format === 'webm').catch(error => {
      stream.destroy();
      return error;
    }));
  let duration = 0;
  let pages = 0;
  let skipped = 0;
  const queue = [url];
  const visited = new Set([normalizeUrl(url).href]);
  let origin;
  try {
    await withBrowser(signal,desktop => withBrowser(signal,async mobile => {
      while (queue.length && duration < maxSeconds && pages+skipped < 12) {
        signal.throwIfAborted();
        const href = queue.shift();
        const base = full ? Math.floor(85*duration/maxSeconds) : 0;
        progress('Opening website',base+4);
        const opened = await Promise.allSettled(layouts.map((view,i) =>
          openWebsite(i ? mobile : desktop,href,view,validate,true,origin)));
        const views = opened.filter(item => item.status === 'fulfilled').map(item => item.value);
        try {
          if (views.length !== 2) {
            if (!pages) throw opened.find(item => item.status === 'rejected').reason;
            skipped++;
            continue;
          }
          progress('Preparing page',base+7);
          const prepared = await Promise.all(views.map(prepare));
          let seconds = mode;
          if (full) {
            origin ??= new URL(views[0].url()).origin;
            visited.add(normalizeUrl(views[0].url()).href);
            for (const link of await collectInternalLinks(views[0],origin)) {
              if (visited.has(link) || visited.size >= 13 || new URL(link).search) continue;
              visited.add(link);
              queue.push(link);
            }
            const screens = Math.max(...prepared.map(p => p.screens));
            seconds = Math.min(maxSeconds-duration,Math.max(5,Math.ceil(3+screens*2.35)));
          }
          const start = Date.now();
          const tick = () => {
            const elapsed = Math.min(seconds,(Date.now()-start)/1000);
            const pct = full ? base+8+(queue.length ? 85*elapsed/maxSeconds : (85-base)*elapsed/seconds)
              : 10+80*elapsed/seconds;
            progress(full ? 'Recording page '+(pages+1)+' · '+Math.floor(duration+elapsed)+'s' : 'Recording showcase',Math.floor(pct));
          };
          tick();
          const timer = setInterval(tick,350);
          try {
            await Promise.all(prepared.map((p,i) => record(p,layouts[i],seconds,full,streams[i],signal)));
          } finally { clearInterval(timer); }
          duration += seconds;
          pages++;
        } finally {
          await Promise.all(views.map(page => page.context().close().catch(() => {})));
        }
      }
    },['--enable-gpu','--force-device-scale-factor=2']),['--enable-gpu']);
    progress('Processing video',94);
  } finally {
    streams.forEach(stream => stream.end());
    const error = (await Promise.all(encoders)).find(Boolean);
    if (error && !signal.aborted) throw error;
  }
  await filmstrip(outputs[0],path.join(dir,'timeline.jpg'),duration,signal);
  return {duration,pages,skipped,limited:!!queue.length,format};
}
