const paths = {
  arrow: 'M4 12h16m-7-7 7 7-7 7',
  back: 'M20 12H4m7-7-7 7 7 7',
  diagonal: 'M5 19 19 5M6 5h13v13',
  link: 'M10 13a5 5 0 0 0 7 .1l4-4a5 5 0 0 0-7-7l-2.3 2.3M14 11a5 5 0 0 0-7-.1l-4 4a5 5 0 0 0 7 7l2.3-2.3',
  menu: 'M3 8h18M3 16h18',
  laptop: 'M4 17V5h16v12M2 19h20',
  phone: 'M8 2.5h8q2 0 2 2v15q0 2-2 2H8q-2 0-2-2v-15q0-2 2-2M11 18.5h2',
  pair: 'M12 17H2V4h17v4M1 20h11M15 10h7v11h-7z',
  flip: 'M12 2v20M8 6v12l-6-2V8zM16 6v12l6-2V8z',
  play: 'M6 4v16l13-8z',
  pause: 'M6 4h3v16H6zM15 4h3v16h-3z',
  restart: 'M5 5v14M19 5 8 12l11 7z',
  full: 'M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5',
  close: 'M5 5l14 14M19 5 5 19',
  reset: 'M3 4v6h6M3 10a9 9 0 1 1 2 8',
  upload: 'M12 16V3m-5 5 5-5 5 5M3 15v6h18v-6',
  settings: 'M3 7h5m4 0h9M3 17h10m4 0h4M8 5h4v4H8zM13 15h4v4h-4z',
};

export function icon(key) {
  return `<svg viewBox="0 0 24 24" aria-hidden="true" fill="${['play','pause'].includes(key) ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"><path d="${paths[key]}"/></svg>`;
}

document.querySelectorAll('[data-icon]').forEach(el => el.outerHTML = icon(el.dataset.icon));

export const samples = [
  { image: 'house', brand: 'Forma®', title: 'Still House', section: 'Architecture', action: 'View project', nav: 'Projects　　 Studio　　 Journal　　 Contact' },
  { image: 'wave', brand: 'Tide Studio', title: 'Undercurrent', section: 'Photography', action: 'Explore series', nav: 'Work　　 About　　 Prints　　 Contact' },
  { image: 'chair', brand: 'Objekt®', title: 'Curve 01', section: 'Collection', action: 'View piece', nav: 'Objects　　 Stories　　 Studio　　 Bag (0)' },
];

export function sampleSite(sample) {
  return `<div class="site ${sample.image}">
    <img src="/assets/${sample.image}.webp" alt="">
    <div class="site-nav"><b>${sample.brand}</b><span>${sample.nav}</span>${icon('menu')}</div>
    <div class="site-copy"><small>${sample.section}</small>${sample.title}<span>${sample.action} ${icon('diagonal')}</span></div>
    <div class="site-footer">01 <i></i> 05</div>
  </div>`;
}

// Keep the screen content independent of the device, layout and animation.
export function mountScene(scene, index = 0) {
  const site = sampleSite(samples[index]);
  scene.innerHTML = `<div class="laptop">
      <div class="lid"><div class="screen">${site}</div></div>
      <div class="base"></div>
    </div>
    <div class="phone"><div class="screen">${site}</div></div>`;
}

export function websiteURL(raw) {
  const text = raw.trim();
  try {
    if (!text || text.length > 2048) return null;
    const url = new URL(/^[a-z]+:\/\//i.test(text) ? text : 'https://' + text);
    if (['http:', 'https:'].includes(url.protocol) && url.hostname.includes('.') &&
        !url.username && !url.password) return url.href;
  } catch { /* Handled by the form. */ }
  return null;
}

export function urlForm(form, onSubmit) {
  const input = form.elements.website;
  input.addEventListener('input', () => input.setCustomValidity(''));
  form.addEventListener('submit', event => {
    event.preventDefault();
    const url = websiteURL(input.value);
    if (!url) {
      input.setCustomValidity('Enter a website address like example.com.');
      input.reportValidity();
      return;
    }
    onSubmit(url);
  });
}
