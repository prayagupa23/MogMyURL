import { icon, mountScene, sampleSite, samples } from './ui.js';

export function setupFeatures() {
  const root = document.querySelector('#features');
  const art = root.querySelector('.feature-art');
  const scene = art.querySelector('.scene');
  const items = [...root.querySelectorAll('details')];
  const demos = [...art.querySelectorAll('[data-demo]')];
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const camera = previewCamera(art);
  let current = 0;

  mountScene(scene, 2);
  art.querySelector('.strip').innerHTML = samples.map(site =>
    `<div class="still">${sampleSite(site)}</div>`
  ).join('');

  function show(index) {
    camera.reset();
    current = index;
    const feature = demos[index].dataset.demo;
    if (feature === 'customize') art.style.setProperty('--previous', '#f3f3f3');
    art.dataset.feature = feature;
    const number = document.createElement('span');
    number.textContent = String(index + 1).padStart(2, '0');
    art.querySelector('.feature-index span').replaceWith(number);
    demos.forEach((demo, n) => { demo.hidden = n !== index; });
    // The layout picker belongs to the device demo. Show both in the other scenes.
    scene.dataset.device = index ? 'pair' : art.querySelector('[data-layout][aria-pressed=true]').dataset.layout;
    if (feature === 'motion' && !reduced.matches) camera.toggle();
  }

  items.forEach((item, i) => {
    item.ontoggle = () => { if (item.open) show(i); };
    item.querySelector('summary').onclick = () => {
      if (!item.open && art.getBoundingClientRect().top < -40 && matchMedia('(max-width:900px)').matches) {
        art.scrollIntoView({block:'nearest'});
      }
    };
  });
  art.querySelectorAll('.feature-arrows button').forEach((button, i) => {
    button.onclick = () => {
      const next = (current + (i ? 1 : -1) + items.length) % items.length;
      items[next].open = true;
    };
  });

  function picker(selector, apply) {
    const buttons = art.querySelectorAll(selector);
    buttons.forEach((button, i) => {
      button.onclick = () => {
        if (button.getAttribute('aria-pressed') === 'true') return;
        buttons.forEach(other => other.setAttribute('aria-pressed', other === button));
        apply(button, i);
      };
    });
    buttons.forEach((button, i) => {
      const active = button.getAttribute('aria-pressed') === 'true';
      button.setAttribute('aria-pressed', active);
      if (active) apply(button, i);
    });
  }

  picker('[data-layout]', button => { scene.dataset.device = button.dataset.layout; });
  picker('[data-demo="customize"] button', (button, i) => {
    const tone = button.style.getPropertyValue('--tone');
    art.style.setProperty('--previous', art.style.getPropertyValue('--backdrop') || '#f3f3f3');
    art.style.setProperty('--backdrop', tone);
    art.style.setProperty('--origin', (32 + i * 12) + '%');
    art.style.setProperty('--angle', [4,-7,8,-4][i] + 'deg');
    art.classList.toggle('dark', i > 1);
    // Replay the circular wipe from the new swatch, even on rapid changes.
    const ink = art.querySelector('.ink');
    ink.replaceWith(ink.cloneNode());
  });

  reduced.addEventListener('change', () => { if (reduced.matches) camera.pause(); });
  new IntersectionObserver(([entry]) => {
    if (!entry.isIntersecting) camera.pause();
  }).observe(art);
}

function previewCamera(art) {
  const play = art.querySelector('[data-demo="motion"] button');
  const seek = art.querySelector('input');
  const time = art.querySelector('time');
  const scene = art.querySelector('.scene');
  let start;
  let frame;

  function draw() {
    const progress = seek.valueAsNumber / Number(seek.max);
    scene.style.setProperty('--camera', (1 - Math.cos(progress * Math.PI)) / 2);
    time.textContent = '0:0' + Math.floor(seek.valueAsNumber);
  }
  function pause() {
    cancelAnimationFrame(frame);
    frame = null;
    play.innerHTML = icon('play');
    play.setAttribute('aria-label', 'Play preview');
  }
  function reset() {
    pause();
    seek.value = 0;
    draw();
  }
  function tick(now) {
    seek.value = (now - start) / 1000;
    draw();
    if (seek.value === seek.max) pause();
    else frame = requestAnimationFrame(tick);
  }
  function toggle() {
    if (frame) return pause();
    if (seek.value === seek.max) reset();
    start = performance.now() - seek.valueAsNumber * 1000;
    play.innerHTML = icon('pause');
    play.setAttribute('aria-label', 'Pause preview');
    frame = requestAnimationFrame(tick);
  }
  play.onclick = toggle;
  seek.oninput = () => { pause(); draw(); };
  return {reset, pause, toggle};
}
