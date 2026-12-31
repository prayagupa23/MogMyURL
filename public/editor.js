import { samples, icon, mountScene, urlForm, websiteURL } from './ui.js';
import { camera, fillScreens, loadClip } from './editor-scene.js';
import { runJob, frameImage, format } from './showcase.js';
import { gradients, compatibleDevice } from './finishes.js';

const find = selector => document.querySelector(selector);
const scene = find('.scene');
const canvas = find('.canvas');
const inspector = find('#inspector');
const dialog = find('dialog');
const source = find('#source');
const form = find('.url-form');
const seek = find('#seek');
const play = find('#play');
const settings = find('#settings');
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

mountScene(scene);

const frames = find('.frames');
const motion = find('#motion');
const duration = find('#duration');
const background = find('#background');
const gradient = find('#gradient');
const entrance = find('#entrance');
if (reducedMotion.matches) entrance.value = 'none';
const flip = find('#flip');
const grid = find('#grid');
const sliders = [...inspector.querySelectorAll('[type=range]')];
const fields = [...sliders, find('#x'), find('#y'), background, gradient, duration, motion, entrance];
const layouts = [...document.querySelectorAll('.toolbar [data-device]')];
document.querySelectorAll('.toolbar button').forEach(button => button.removeAttribute('title'));
let currentSource;
let clips = [];
const lengths = find('.lengths');
const sampleDurations = duration.innerHTML;
function selectedMode() {
  const value = lengths.querySelector(':checked').value;
  return value === 'full' ? value : Number(value);
}
lengths.onchange = () => {
  find('#length-help').textContent = selectedMode() === 'full'
    ? 'Scroll each page from top to bottom and follow public links on this site. Up to 12 pages or 5 minutes.'
    : 'Record a smooth scroll on desktop and mobile, or use an existing recording.';
};
let ratio = '16:9';
let animation;
let started;
let noticeTimer;

function notify(message) {
  const notice = find('#notice');
  notice.textContent = message;
  notice.classList.add('visible');
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => notice.classList.remove('visible'), 2000);
}

function changeSource(next,loaded) {
  renderSource(next,loaded);
  update();
  commit();
}

function renderSource(next,loaded) {
  pause();
  clips = loaded || [];
  currentSource = next;
  device(next.upload ? (next.portrait ? 'phone' : 'laptop') : scene.dataset.device);
  const {sample,url,id} = next;
  const scroll = motion.querySelector('[value=scroll]');
  scroll.disabled = !!id;
  scroll.textContent = id ? 'Page scroll · samples only' : 'Page scroll';
  if (id && motion.value === 'scroll') motion.value = 'push';
  duration.disabled = !!id;
  if (id) duration.replaceChildren(new Option(clock(next.duration),String(next.duration)));
  else duration.innerHTML = sampleDurations;
  if (id && !loaded) {
    Promise.all(next.videos.map(src => loadClip(src))).then(media => {
      if (currentSource !== next) return;
      clips = media;
      fillScreens(scene,{clips});
      syncClips();
    }).catch(error => notify(error.message));
  }
  restart();
  dialog.close();
  const name = next.name || samples[sample].title;
  source.querySelector('span').textContent = name;
  source.setAttribute('aria-label', name + ' — change website or recording');
  form.elements.website.value = url || '';
  form.querySelector('button').textContent = url ? 'Record again' : 'Record';
  form.elements.website.setCustomValidity('');
  const photo = 'url("' + (next.cover || '/assets/' + samples[sample].image + '.webp') + '")';
  document.body.style.setProperty('--photo',photo);
  document.body.style.setProperty('--detail', id ? photo : 'url("/assets/' + samples[sample].image + '-detail.webp")');
  frames.dataset.move = motion.value;
  frames.replaceChildren();
  frames.classList.toggle('recorded',!!id);
  frames.style.setProperty('--strip',id ? 'url("/api/showcases/'+next.id+'/timeline.jpg")' : 'none');
  for (let i = 0; i < 18; i++) {
    const frame = document.createElement('i');
    frame.style.setProperty('--offset',100*i/17+'%');
    frames.append(frame);
  }
  fillScreens(scene, {sample,images:id ? [next.cover] : undefined,clips:loaded});
  find('#still').hidden = !id;
  busy();
}

form.elements.website.addEventListener('input',() => {
  form.querySelector('button').textContent = 'Record';
  find('#capture-error').hidden = true;
});
source.onclick = () => {
  pause();
  find('#file-error').hidden = true;
  dialog.showModal();
  form.elements.website.focus();
};
find('#dismiss').onclick = () => dialog.close();
urlForm(form, captureUrl);
samples.forEach(({title,image}, sample) => {
  const button = document.createElement('button');
  button.innerHTML = `<img src="/assets/${image}.webp" alt="">${title}`;
  button.onclick = () => changeSource({sample});
  find('.samples').append(button);
});
find('#upload').onclick = () => find('#file').click();

find('#file').onchange = event => {
  loadRecording(event.target.files[0]);
  event.target.value = '';
};
function loadRecording(file) {
  if (!file) return;
  if (!/\.(mp4|mov|webm)$/i.test(file.name) || file.size > 250*1024*1024) {
    find('#file-error').hidden = false;
    return;
  }
  captureUrl(null,file);
}
dialog.onclose = () => dialog.classList.remove('dropping');
for (const type of ['dragover', 'dragleave', 'drop']) {
  window.addEventListener(type, event => {
    if (!event.dataTransfer.types.includes('Files')) return;
    event.preventDefault();
    if (expanded() || controller || exporting) return;
    if (type === 'dragleave' && !dialog.open) return;
    if (!dialog.open) source.click();
    dialog.classList.toggle('dropping', type === 'dragover');
    if (type === 'drop') loadRecording(event.dataTransfer.files[0]);
  });
}

function panel(open) {
  inspector.classList.toggle('open', open);
  settings.setAttribute('aria-expanded', open);
}
settings.onclick = () => panel(!inspector.classList.contains('open'));
find('#close-panel').onclick = () => { panel(false); settings.focus(); };

function device(layout) {
  if (!compatibleDevice(currentSource,layout)) layout = currentSource.portrait ? 'phone' : 'laptop';
  scene.dataset.device = layout;
  if (currentSource?.upload && clips.length) fillScreens(scene,{clips});
  flip.disabled = layout !== 'pair';
  for (const button of layouts) {
    button.disabled = !compatibleDevice(currentSource,button.dataset.device);
    button.setAttribute('aria-pressed', button.dataset.device === layout);
    if (button.disabled) button.title = 'Unavailable for this recording’s aspect ratio';
    else button.removeAttribute('title');
  }
}
layouts.forEach(button => button.onclick = () => {
  device(button.dataset.device);
  commit();
});
flip.onclick = () => {
  scene.dataset.flip = scene.dataset.flip !== 'true';
  flip.setAttribute('aria-pressed', scene.dataset.flip);
  commit();
};
grid.onclick = () => grid.setAttribute('aria-pressed', canvas.classList.toggle('grid'));

const formats = ['16:9', '4:3', '1:1', '4:5', '9:16'].map(value => {
  const button = document.createElement('button');
  button.type = 'button';
  button.innerHTML = '<i></i>' + value;
  const [w,h] = value.split(':').map(Number);
  button.style.setProperty('--w', 21 * w / Math.max(w,h) + 'px');
  button.style.setProperty('--h', 21 * h / Math.max(w,h) + 'px');
  button.value = value;
  button.onclick = () => {
    ratio = value;
    update();
    commit();
  };
  find('.ratios').append(button);
  return button;
});
const swatches = ['#ffffff','#f2f2f2','#dddddd','#b0b0b0','#666666','#181818'].map(tone => {
  const button = document.createElement('button');
  button.type = 'button';
  button.setAttribute('aria-label', 'Background ' + tone);
  button.style.backgroundColor = tone;
  button.value = tone;
  button.onclick = () => { gradient.value = ''; background.value = tone; update(); commit(); };
  find('.swatches').insertBefore(button, background.parentElement);
  return button;
});

const gradientButtons = Object.entries(gradients).map(([name,css]) => {
  const button = document.createElement('button');
  button.type = 'button';
  button.title = name;
  button.setAttribute('aria-label',name+' gradient');
  button.style.background = css;
  button.value = name;
  button.onclick = () => { gradient.value = name; update(); commit(); };
  find('.gradients').append(button);
  return button;
});

// Numeric controls and sliders edit the same value. Only commit at the end of a gesture.
function clamp(field, value) {
  return Math.min(+field.max, Math.max(+field.min, Math.round(value)));
}
for (const slider of sliders) {
  const label = document.createElement('label');
  const unit = slider.id === 'angle' ? '°' : '%';
  label.className = 'amount';
  const number = document.createElement('input');
  number.type = 'number';
  number.min = slider.min;
  number.max = slider.max;
  number.setAttribute('aria-label', slider.labels[0].textContent + ' in ' + (unit === '%' ? 'percent' : 'degrees'));
  label.append(number, unit);
  slider.parentElement.append(label);
  number.oninput = () => {
    if (number.value !== '') {
      slider.value = clamp(slider, number.valueAsNumber);
      update();
    }
  };
  number.onchange = () => { number.value = slider.value; commit(); };
  number.onblur = () => { number.value = slider.value; };
}
for (const field of fields) {
  field.oninput = () => {
    if (field === background) gradient.value = '';
    if (field === duration || field === motion || field === entrance) restart();
    update();
  };
  field.onchange = () => {
    if (field.type === 'number') field.value = clamp(field, +field.value);
    update();
    commit();
    if (!reducedMotion.matches && ((field === motion && motion.value !== 'still') ||
        (field === entrance && entrance.value !== 'none'))) toggle();
  };
}
inspector.onsubmit = event => event.preventDefault();

function update() {
  frames.dataset.move = motion.value;
  const [w,h] = ratio.split(':').map(Number);
  canvas.style.setProperty('--ratio', w / h);
  formats.forEach(button => button.setAttribute('aria-pressed', button.value === ratio));
  canvas.style.background = gradients[gradient.value] || background.value;
  gradientButtons.forEach(button => button.setAttribute('aria-pressed',button.value === gradient.value));
  swatches.forEach(button => button.setAttribute('aria-pressed', !gradient.value && button.value === background.value));
  background.parentElement.classList.toggle('custom', !gradient.value && !swatches.some(b => b.value === background.value));
  background.parentElement.style.setProperty('--tone',background.value);
  sliders.forEach(input => {
    const number = input.parentElement.querySelector('input[type=number]');
    if (number !== document.activeElement) number.value = input.value;
    input.style.setProperty('--filled', 100 * (input.value - input.min) / (input.max - input.min) + '%');
  });
  scene.style.rotate = find('#angle').value + 'deg';
  scene.style.setProperty('--depth', find('#shadow').value / 100);
  if (seek.max !== duration.value || !find('.ticks').childElementCount) {
    seek.max = duration.value;
    find('#total').textContent = clock(+duration.value);
    const ticks = find('.ticks');
    ticks.replaceChildren();
    const divisions = 5;
    for (let i = 0; i <= divisions; i++) {
      const tick = document.createElement('span');
      tick.textContent = Math.round(i * duration.value / divisions * 10)/10 + 's';
      ticks.append(tick);
    }
  }
  position();
  draw();
}
const x = find('#x');
const y = find('#y');
function position() {
  scene.style.left = 50 + clamp(x, +x.value) + '%';
  scene.style.top = 50 + clamp(y, +y.value) + '%';
}

function center() {
  x.value = y.value = 0;
  position();
  commit();
}
find('#center').onclick = center;

let drag;
canvas.onpointerdown = e => {
  if (e.button || drag || expanded()) return;
  pause();
  canvas.setPointerCapture(e.pointerId);
  drag = {id:e.pointerId, left:e.clientX, top:e.clientY, x:+x.value, y:+y.value, rect:canvas.getBoundingClientRect()};
};
canvas.onpointermove = e => {
  if (e.pointerId !== drag?.id) return;
  const {left, top, rect} = drag;
  function snap(field, val, length) {
    return !e.altKey && Math.abs(val * length) < 500 ? 0 : clamp(field, val);
  }
  x.value = snap(x, drag.x + (e.clientX-left)*100/rect.width, rect.width);
  y.value = snap(y, drag.y + (e.clientY-top)*100/rect.height, rect.height);
  canvas.classList.add('dragging');
  canvas.classList.toggle('vertical', +x.value === 0);
  canvas.classList.toggle('horizontal', +y.value === 0);
  position();
};
canvas.onlostpointercapture = event => {
  if (event.pointerId !== drag?.id) return;
  drag = null;
  canvas.classList.remove('dragging','horizontal','vertical');
  commit();
};
canvas.ondblclick = () => { if (!expanded()) center(); };
canvas.onkeydown = e => {
  const moves = {ArrowLeft:[x,-1], ArrowRight:[x,1], ArrowUp:[y,-1], ArrowDown:[y,1]};
  if (!moves[e.key] || expanded()) return;
  e.preventDefault();
  const [field,delta] = moves[e.key];
  field.value = clamp(field,+field.value + delta * (e.shiftKey ? 5 : 1));
  position();
  commit();
};

// Store references to source files, never duplicate their bytes in history.
const undo = find('#undo');
const redo = find('#redo');
const edits = [];
let cursor = -1;
function snapshot() {
  return {
    source:currentSource, ratio, device:scene.dataset.device, flip:scene.dataset.flip,
    values:fields.map(field=>field.value),
  };
}
function syncHistory() {
  undo.disabled = cursor < 1;
  redo.disabled = cursor === edits.length - 1;
}
function commit() {
  const next = snapshot();
  const last = edits[cursor];
  if (last && last.source === next.source && last.ratio === next.ratio &&
      last.device === next.device && last.flip === next.flip &&
      last.values.every((value,i)=>value === next.values[i])) return;
  edits.splice(cursor+1);
  edits.push(next);
  if (edits.length > 60) edits.shift();
  cursor = edits.length - 1;
  syncHistory();
}
function restore(state) {
  pause();
  if (currentSource !== state.source) renderSource(state.source);
  ratio = state.ratio;
  device(state.device);
  scene.dataset.flip = state.flip;
  flip.setAttribute('aria-pressed',state.flip);
  fields.forEach((field,i)=>field.value = state.values[i]);
  update();
  syncHistory();
}
undo.onclick = () => restore(edits[--cursor]);
redo.onclick = () => restore(edits[++cursor]);
inspector.onreset = e => {
  e.preventDefault();
  restore({...defaults,source:currentSource});
  if (currentSource.id) { duration.value = String(currentSource.duration); update(); }
  restart();
  commit();
  notify('Scene reset');
};

// Scrubbing and realtime playback share a normalized, reversible camera path.
const track = find('.track');
const readout = find('time');
const scale = find('#scale');
function clock(t,precise=false) {
  const value = Math.round(t*(precise ? 100 : 1));
  const seconds = precise ? Math.floor(value/100) : value;
  return String(Math.floor(seconds/60)).padStart(2,'0')+':'+String(seconds%60).padStart(2,'0')+
    (precise ? '.'+String(value%100).padStart(2,'0') : '');
}
function draw() {
  const t = seek.valueAsNumber;
  const fraction = t / Number(seek.max);
  camera(scene, motion.value, scale.value, fraction, entrance.value, +duration.value);
  readout.textContent = clock(t,true);
  track.style.setProperty('--playhead',fraction * 100 + '%');
}
function pause() {
  cancelAnimationFrame(animation);
  animation = null;
  clips.forEach(video => video.pause());
  play.innerHTML = icon('play');
  play.setAttribute('aria-label','Play');
}
function restart() {
  pause();
  seek.value = 0;
  syncClips();
  draw();
}
function syncClips() {
  for (const video of clips) {
    video.currentTime = video.duration * seek.valueAsNumber / Number(seek.max);
  }
}
function tick(now) {
  if (clips.length) {
    const [lead,other] = clips;
    seek.value = lead.currentTime / lead.duration * Number(seek.max);
    if (other && Math.abs(other.currentTime - lead.currentTime) > .09 && !other.seeking) {
      other.currentTime = lead.currentTime;
    }
    if (lead.ended) {
      restart();
      if (!reducedMotion.matches) toggle();
      return;
    }
  } else seek.value = (now - started) / 1000;
  draw();
  if (!clips.length && seek.value === seek.max) pause();
  else animation = requestAnimationFrame(tick);
}
function toggle() {
  if (animation) return pause();
  if (currentSource.id && !clips.length) return notify('Recording is loading. Try again in a moment.');
  if (seek.value === seek.max) seek.value = 0;
  syncClips();
  for (const video of clips) {
    video.playbackRate = video.duration / Number(seek.max);
    video.play().catch(error => {
      if (error.name === 'AbortError' || !clips.includes(video)) return;
      pause();
      notify('Press play to start the preview.');
    });
  }
  started = performance.now() - seek.valueAsNumber * 1000;
  play.innerHTML = icon('pause');
  play.setAttribute('aria-label','Pause');
  animation = requestAnimationFrame(tick);
}
play.onclick = toggle;
seek.oninput = () => { pause(); syncClips(); draw(); };
find('#restart').onclick = () => { restart(); if (clips.length) toggle(); };
find('#finish').onclick = () => { pause(); seek.value = seek.max; syncClips(); draw(); };
reducedMotion.onchange = () => { if (reducedMotion.matches) pause(); };

const expanded = () => document.body.classList.contains('expanded');
let previousFocus;
function expand(active) {
  if (active) previousFocus = document.activeElement;
  document.body.classList.toggle('expanded', active);
  inspector.hidden = active;
  for (const el of document.querySelectorAll('header,.toolbar,#inspector,#duration,.track,.canvas')) el.inert = active;
  const exit = find('#expand');
  exit.innerHTML = icon(active ? 'close' : 'full');
  exit.title = active ? 'Exit preview' : 'Expand preview';
  exit.setAttribute('aria-label', exit.title);
  if (active) play.focus({preventScroll:true});
  else {
    pause();
    previousFocus?.focus({preventScroll:true});
  }
}
find('#expand').onclick = () => expand(!expanded());
find('#preview').onclick = () => {
  restart();
  expand(true);
  if (!reducedMotion.matches) toggle();
};
document.addEventListener('keydown', e => {
  if (controller) {
    if (e.key === 'Escape') controller.abort();
    return;
  }
  if (dialog.open || result.open) return;
  if (e.key === 'Escape') {
    if (expanded()) expand(false);
    else panel(false);
    return;
  }
  if (e.target.matches('input,select')) {
    if (e.key === 'Enter' && e.target.type === 'number') e.target.blur();
    return;
  }
  if (e.code === 'Space' && !e.target.closest('button, a')) {
    e.preventDefault();
    toggle();
  }
  if (expanded()) return;
  if (e.ctrlKey || e.metaKey) {
    if (e.code === 'KeyZ' || e.code === 'KeyY') {
      e.preventDefault();
      (e.shiftKey || e.code === 'KeyY' ? redo : undo).click();
    }
  } else if (e.code === 'KeyG') grid.click();
});

const capture = find('#capture');
const exportButton = find('#export');
const preview = find('#preview');
const result = find('#result');
let controller;
let exporting = false;

async function post(path, data, signal) {
  const response = await fetch('/api/' + path, {
    method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(data), signal,
  });
  if (!response.ok) {
    const result = await response.json().catch(() => ({}));
    throw new Error(result.error || 'Processing failed. Please try again.');
  }
  return response;
}

function busy() {
  const loading = !!controller;
  capture.hidden = !loading;
  for (const el of [source, preview, inspector, canvas, find('.toolbar'), find('.timeline'), undo, redo]) {
    el.inert = loading;
  }
  source.disabled = exporting;
  exportButton.disabled = loading || exporting;
  exportButton.setAttribute('aria-busy', String(exporting));
  const label = currentSource.id ? 'Export MP4' : 'Export PNG';
  exportButton.title = label;
  exportButton.setAttribute('aria-label',label);
  exportButton.querySelector('span').textContent = exporting ? 'Rendering…' : label;
  find('#still').disabled = exporting;
}

function progress(stage,value) {
  find('#stage').textContent = stage;
  find('#capture progress').value = value;
  find('#capture output').value = value+'%';
}

function beginJob(isExport,upload=false) {
  dialog.close();
  panel(false);
  pause();
  controller = new AbortController();
  const cancel = find('#cancel-capture');
  cancel.disabled = false;
  cancel.textContent = 'Cancel';
  controller.signal.onabort = () => {
    cancel.disabled = true;
    cancel.textContent = 'Cancelling…';
  };
  const mode = selectedMode();
  find('#process').textContent = isExport ? 'Export  /  MP4' : upload ? 'Import  /  Recording'
    : 'Smooth Showcase  /  '+(mode === 'full' ? 'Full site' : mode+' s');
  progress(isExport ? 'Preparing composition' : upload ? 'Uploading recording' : 'Validating URL',0);
  busy();
  cancel.focus({preventScroll:true});
  return controller.signal;
}

async function captureUrl(url,file) {
  if (controller || exporting) return;
  const signal = beginJob(false,!!file);
  find('#capture-error').hidden = true;
  find('#file-error').hidden = true;
  try {
    const job = file ? await runJob('upload?format='+format,file,signal,progress)
      : await runJob('',{url,mode:selectedMode(),format},signal,progress);
    progress('Placing recording inside mockup',95);
    const videos = (file ? ['recording'] : ['laptop','phone'])
      .map(name => job.path+name+'.'+job.format);
    const loaded = await Promise.all(videos.map(src => loadClip(src,signal)));
    signal.throwIfAborted();
    progress('Preparing final preview',99);
    const name = file ? file.name.replace(/\.[^.]+$/,'') || 'Recording' : new URL(url).hostname;
    const cover = frameImage(loaded[0],240);
    changeSource({url,id:job.id,name,videos,duration:job.duration,cover,
      upload:job.upload,portrait:job.portrait,square:job.square},loaded);
    notify(job.skipped || job.limited ? job.pages+' pages recorded · '+(job.skipped ? job.skipped+' skipped' : 'Tour limit reached')
      : 'Showcase ready to export');
    if (!reducedMotion.matches && !document.hidden) toggle();
  } catch (error) {
    if (!file) {
      form.elements.website.value = url;
      form.querySelector('button').textContent = signal.aborted ? 'Restart' : 'Retry';
    }
    if (!signal.aborted) {
      find('#capture-error').textContent = error.message;
      find('#capture-error').hidden = false;
    }
    dialog.showModal();
    (file ? find('#upload') : form.elements.website).focus();
  } finally {
    controller = null;
    busy();
  }
}

function composition() {
  return {
    ratio, device:scene.dataset.device, flip:scene.dataset.flip === 'true',
    x:+x.value, y:+y.value, scale:+scale.value,
    angle:+find('#angle').value, shadow:+find('#shadow').value, background:background.value,
    motion:motion.value, entrance:entrance.value, gradient:gradient.value,
    fraction:seek.valueAsNumber / Number(seek.max), duration:currentSource.duration ?? +duration.value,
  };
}

async function exportVideo() {
  if (controller || exporting) return;
  const signal = beginJob(true);
  const download = find('#download');
  const retry = find('#retry-export');
  try {
    const state = composition();
    const {path} = await runJob(currentSource.id+'/export',state,signal,progress);
    signal.throwIfAborted();
    download.download = currentSource.name.replace(/[^a-z0-9.-]+/gi,'-')+'-'+state.device+'-'+ratio.replace(':','x')+'.mp4';
    download.href = path+'showcase.mp4?name='+encodeURIComponent(download.download);
    download.hidden = false;
    retry.hidden = true;
    find('#result-title').textContent = 'Showcase ready.';
    result.querySelector('p').textContent = 'Your download should start automatically. You can also save it here.';
    result.showModal();
    download.click();
  } catch (error) {
    if (signal.aborted) return notify('Export cancelled');
    download.hidden = true;
    retry.hidden = false;
    find('#result-title').textContent = 'Export failed.';
    result.querySelector('p').textContent = error.message;
    result.showModal();
  } finally {
    controller = null;
    busy();
  }
}
find('#close-result').onclick = () => result.close();
find('#retry-export').onclick = () => { result.close(); exportVideo(); };

async function exportPng() {
  if (exporting || controller) return;
  pause();
  exporting = true;
  busy();
  const {sample,id} = currentSource;
  const name = currentSource.name || samples[sample].title;
  try {
    const state = {...composition(),sample};
    if (id) {
      if (!clips.length) throw new Error('Wait for the recording to load, then try again.');
      const media = clips;
      await Promise.all(media.map(video => video.seeking
        ? new Promise(resolve => video.addEventListener('seeked',resolve,{once:true})) : null));
      state.images = media.map(video => frameImage(video));
    }
    const response = await post('export',state);
    const link = document.createElement('a');
    link.href = URL.createObjectURL(await response.blob());
    link.download = (name.replace(/[^a-z0-9.-]+/gi,'-') || 'MogMyURL') + '-mockup.png';
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(link.href),60000);
    notify('PNG ready');
  } catch (error) {
    notify(error.message);
  } finally {
    exporting = false;
    busy();
  }
}
find('#cancel-capture').onclick = () => controller?.abort();
exportButton.onclick = () => currentSource.id ? exportVideo() : exportPng();
find('#still').onclick = exportPng;

device('pair');
scene.dataset.flip = 'false';
const defaults = snapshot();
const index = Number(new URLSearchParams(location.search).get('sample'));
const url = websiteURL(sessionStorage.getItem('showcase-url') || '');
sessionStorage.removeItem('showcase-url');
changeSource({sample: samples[index] ? index : 0});
update();
if (url) {
  form.elements.website.value = url;
  source.click();
  lengths.querySelector(':checked').focus();
}
