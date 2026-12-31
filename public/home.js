import { samples, mountScene, urlForm } from './ui.js';
import { playStory } from './film.js';
import { setupFeatures } from './features.js';
import { renderExample } from './hero.js';

const find = selector => document.querySelector(selector);
const example = find('#example');
const menu = find('#menu');
const dots = samples.map((sample, index) => {
  const button = document.createElement('button');
  button.setAttribute('aria-label', sample.title);
  button.onclick = () => show(index);
  find('.dots').append(button);
  return button;
});
let current;
function show(index) {
  current = (index + samples.length) % samples.length;
  renderExample(example.firstChild, current);
  example.href = '/editor.html?sample=' + current;
  example.setAttribute('aria-label', 'Edit ' + samples[current].title + ' example');
  find('#caption').textContent = '0' + (current + 1) + '    /    ' + samples[current].title;
  dots.forEach((dot, i) => dot.setAttribute('aria-pressed', i === current));
}
show(0);
find('#prev').onclick = () => show(current - 1);
find('#next').onclick = () => show(current + 1);
let start;
example.addEventListener('touchstart', e => start = e.touches[0].clientX, {passive:true});
example.addEventListener('touchend', e => {
  const dx = start - e.changedTouches[0].clientX;
  if (Math.abs(dx) > 45) show(current + Math.sign(dx));
});

urlForm(find('.url-form'), url => {
  sessionStorage.setItem('showcase-url', url);
  location.assign('/editor.html');
});
menu.onclick = () => menu.setAttribute('aria-expanded', menu.getAttribute('aria-expanded') !== 'true');
document.addEventListener('click', e => {
  if (!menu.contains(e.target)) menu.setAttribute('aria-expanded', false);
});
document.addEventListener('keydown', e => {
  if (e.key === 'Escape') menu.setAttribute('aria-expanded', false);
});

mountScene(find('.demo .scene'), 1);
setupFeatures();
playStory();
