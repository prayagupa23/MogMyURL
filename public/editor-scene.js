import { mountScene } from './ui.js';
import { renderExample } from './hero.js';
import { phase } from './motion.js';
import { gradients, entrances, entranceSeconds } from './finishes.js';

export function loadClip(src,signal) {
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';
  video.className = 'clip';
  return new Promise((resolve,reject) => {
    const timer = setTimeout(fail,15000);
    function cleanup() {
      clearTimeout(timer);
      signal?.removeEventListener('abort',fail);
      video.onerror = video.onloadeddata = null;
    }
    function fail() {
      cleanup();
      video.removeAttribute('src');
      video.load();
      reject(new Error('Could not play this recording. Check your browser’s video support and retry.'));
    }
    signal?.addEventListener('abort',fail,{once:true});
    video.onerror = fail;
    video.onloadeddata = () => { cleanup(); resolve(video); };
    video.src = src;
  });
}

// Both the interactive canvas and offline renderers use the same screen markup.
export function fillScreens(scene, { sample, images, clips }) {
  if (clips) {
    if (clips.length === 1) {
      const active = scene.querySelector('.'+scene.dataset.device+' .screen');
      for (const screen of scene.querySelectorAll('.screen')) {
        if (screen !== active) screen.replaceChildren();
      }
      if (clips[0].parentElement !== active) active.replaceChildren(clips[0]);
      return;
    }
    scene.querySelectorAll('.screen').forEach((screen,i) => screen.replaceChildren(clips[i]));
    return;
  }
  if (!images) {
    const template = document.createElement('div');
    renderExample(template, sample);
    const pages = template.querySelectorAll('.folio');
    scene.querySelectorAll('.screen').forEach((screen, i) => screen.replaceChildren(pages[i]));
    return;
  }
  scene.querySelectorAll('.screen').forEach((screen, i) => {
    const img = new Image();
    img.src = images[i] ?? images[0];
    img.alt = i ? 'Phone screenshot' : 'Laptop screenshot';
    img.className = 'shot';
    screen.replaceChildren(img);
  });
}

export function camera(scene, motion, scale, fraction, entrance='none', duration=10) {
  const ease = (1 - Math.cos(Math.PI * fraction)) / 2;
  const moves = {
    push: [ease * .12,0,0],
    pull: [(1-ease) * .12,0,0],
    drift: [.05,(ease-.5) * 12,0],
    orbit: [.08 * Math.sin(Math.PI * fraction),0,(ease-.5) * 22],
    scroll: [0,0,0],
    still: [0,0,0],
  };
  const [zoom,pan,turn] = moves[motion];
  const move = entrances[entrance];
  const u = Math.min(1,fraction*duration/entranceSeconds(duration));
  const offset = (1-u)**2 * Math.cos(2.35*u);
  scene.style.scale = scale / 100 * (1+zoom+move.zoom*offset);
  scene.style.transform = 'perspective(145cqw) translate('+(pan+100*move.x*offset)+'%,'+
    (100*move.y*offset)+'%) rotateY('+(turn+move.turn*offset)+'deg)';
  scene.style.setProperty('--desktop-page', motion === 'scroll' ? phase(fraction,.04,.87) : 0);
  scene.style.setProperty('--mobile-page', motion === 'scroll' ? phase(fraction,.17,.98) : 0);
}

export async function renderStill(state) {
  const canvas = document.querySelector('.canvas');
  const scene = canvas.querySelector('.scene');
  mountScene(scene);
  fillScreens(scene, state);
  scene.dataset.device = state.device;
  scene.dataset.flip = state.flip;
  canvas.style.background = gradients[state.gradient] || state.background;
  scene.style.left = (50 + state.x) + '%';
  scene.style.top = (50 + state.y) + '%';
  scene.style.rotate = state.angle + 'deg';
  scene.style.setProperty('--depth', state.shadow / 100);
  camera(scene, state.motion, state.scale, state.fraction,state.entrance,state.duration);
  await Promise.all([...scene.querySelectorAll('img')].map(img => img.decode()));
  await document.fonts.ready;
  await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
}
