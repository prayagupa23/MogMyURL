import { layers, phase } from './motion.js';
import { samples, mountScene } from './ui.js';

const spreads = [
  ['Inside Still House', 'A retreat in the Dolomites', 'Architecture'],
  ['Below the swell', 'North Pacific, winter', 'Field notes'],
  ['The finer details', 'Tubular steel and leather', 'Material study'],
];

// Only the homepage needs a second page inside each sample screen.
export function renderExample(scene, index) {
  mountScene(scene, index);
  const [headline, caption, section] = spreads[index];
  scene.querySelectorAll('.screen').forEach(screen => {
    const pages = document.createElement('div');
    pages.className = 'folio';
    pages.append(screen.firstElementChild);
    pages.insertAdjacentHTML('beforeend', `
      <div class="project-page">
        <div class="project-copy">
          <small>02 &nbsp; / &nbsp; ${section}</small>
          <div>${headline}</div><span>${caption}</span>
        </div>
        <img src="/assets/${samples[index].image}-detail.webp" alt="" decoding="async">
      </div>`);
    screen.append(pages);
  });
}

function setupPointer(stage, example) {
  const enabled = matchMedia('(min-width:741px) and (hover:hover) and (pointer:fine) and (prefers-reduced-motion:no-preference)');
  const center = () => layers(example, {mx:0, my:0});
  let frame;
  function rest() {
    cancelAnimationFrame(frame);
    center();
  }
  stage.addEventListener('pointermove', event => {
    if (!enabled.matches || event.pointerType !== 'mouse') return;
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => {
      const box = stage.getBoundingClientRect();
      if (!box.width || !box.height) return;
      layers(example, {
        mx:2 * (event.clientX - box.left) / box.width - 1,
        my:2 * (event.clientY - box.top) / box.height - 1,
      });
    });
  });
  stage.addEventListener('pointerleave', rest);
  enabled.addEventListener('change', rest);
  window.addEventListener('blur', rest);
}

export function heroSequence() {
  const element = document.querySelector('.hero');
  const pin = element.querySelector('.hero-frame');
  const intro = element.querySelector('.hero-intro');
  const stage = element.querySelector('.gallery-stage');
  const example = element.querySelector('#example');
  const header = document.querySelector('.topbar');
  const finishOpening = () => document.body.classList.remove('opening');
  const medium = matchMedia('(max-width:740px)');

  // Don't replay the opening when changing examples, restoring scroll or tabbing in.
  document.addEventListener('pointerdown', finishOpening, {once:true});
  document.addEventListener('focusin', finishOpening, {once:true});
  document.addEventListener('animationend', e => {
    if (e.animationName === 'phone-in') finishOpening();
  });
  setupPointer(stage, example);

  // Measure untransformed boxes only when the available space changes.
  function fit() {
    const bar = parseFloat(getComputedStyle(element).getPropertyValue('--bar'));
    const center = medium.matches
      ? stage.parentElement.offsetTop + example.offsetTop + example.clientHeight / 2
      : stage.offsetTop + stage.clientHeight / 2;
    const lift = (pin.clientHeight + bar) / 2 - center;
    const maxWidth = medium.matches
      ? Math.min(stage.parentElement.clientWidth * .98, pin.clientHeight * .94)
      : Math.min(stage.clientWidth * .83, (stage.clientWidth - 118) / 1.08, pin.clientHeight * 1.18);
    pin.style.setProperty('--lift', lift + 'px');
    pin.style.setProperty('--grow', Math.max(0, maxWidth / Math.max(1, example.clientWidth) - 1));
  }
  const observer = new ResizeObserver(fit);
  [pin, stage, stage.parentElement, example].forEach(node => observer.observe(node));

  function render(rect, vh, height) {
    const travel = Math.max(1, rect.height - height);
    const t = Math.min(1, Math.max(0, -rect.top / travel));
    if (t > .005) {
      finishOpening();
      element.classList.add('in-motion');
    }
    const focus = phase(t, .025, .46);
    const retreat = phase(t, 0, .31);
    const exit = phase(rect.bottom / height, 1, .26);
    layers(header, {compact:phase(-rect.top, 0, Math.min(190, vh * .25))});
    layers(element, {
      focus, retreat, exit,
      split:phase(t, .2, .56),
      desktop:phase(t, .395, .87),
      mobile:phase(t, .49, .96),
      arc:Math.sin(phase(t, .29, .98) * Math.PI),
      progress:t,
    });
    const hidden = retreat > .9;
    if (intro.inert !== hidden) intro.inert = hidden;
  }

  function reset() {
    element.removeAttribute('style');
    header.removeAttribute('style');
    intro.inert = false;
    finishOpening();
  }

  return {element, pin, render, reset};
}
