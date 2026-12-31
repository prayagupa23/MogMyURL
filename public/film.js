import {layers, phase, scrollScenes} from './motion.js';
import { heroSequence } from './hero.js';

export function playStory() {
  const hero = heroSequence();
  const how = document.querySelector('#how');
  const film = how.querySelector('.film');
  const features = document.querySelector('#features');
  const end = document.querySelector('.end');
  const chapters = [...how.querySelectorAll('article')];
  const buttons = [...how.querySelectorAll('.steps button')];
  const stops = [.1, .5, .94];
  let selected = 0;

  function compose(progress, entrance = 1, exit = 0) {
    const frame = phase(progress, .18, .42);
    const share = phase(progress, .58, .84);
    const current = Math.round(frame + share);
    if (selected !== current) {
      chapters[selected].hidden = true;
      buttons[selected].setAttribute('aria-pressed', false);
      chapters[current].hidden = false;
      buttons[current].setAttribute('aria-pressed', true);
      selected = current;
    }
    layers(film, {
      entrance, exit, frame, share,
      offset: current - frame - share,
      reveal: phase(progress, -.2, .075),
      tools: phase(progress, .29, .45) - phase(progress, .55, .68),
      phone: phase(progress, .26, .48),
      finish: phase(progress, .76, .93),
      travel: progress,
      tilt: Math.sin(frame * Math.PI) - .6 * Math.sin(share * Math.PI),
    });
  }

  const isFilm = () => document.documentElement.classList.contains('cinematic');
  buttons.forEach((button, i) => {
    button.onclick = () => {
      if (!isFilm()) return compose(stops[i]);
      const distance = how.offsetHeight - film.offsetHeight;
      const start = scrollY + how.getBoundingClientRect().top - parseFloat(getComputedStyle(film).top);
      window.scrollTo({top:start + distance * stops[i], behavior:'smooth'});
    };
  });

  scrollScenes([
    hero,
    {element:how, pin:film, render(rect, vh, pinHeight) {
      const duration = rect.height - pinHeight;
      const t = Math.max(-.35, Math.min(1, (vh - pinHeight - rect.top) / duration));
      compose(t, phase(rect.top / vh, .96, .1), phase(rect.bottom / vh, 1, .05));
    }},
    {element:features, render(rect, vh) {
      layers(features, {arrive:phase(rect.top / vh, 1, .16), depart:phase(rect.bottom / vh, .75, 0)});
    }},
    {element:end, render(rect, vh) {
      layers(end, {open:phase(rect.top / vh, 1, .32), glide:phase(rect.top / vh, 1, -.4)});
    }},
  ], () => {
    hero.reset();
    [features, end].forEach(el => el.removeAttribute('style'));
    compose(stops[selected]);
  });
}
