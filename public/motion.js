// A scrubbed timeline. Read layout once per frame, then update the layers.
// No wheel/touch interception or independent animation loop.
export function phase(progress, start, end) {
  const t = Math.max(0, Math.min(1, (progress - start) / (end - start)));
  return t * t * (3 - 2 * t);
}

export function scrollScenes(scenes, fallback) {
  const simple = matchMedia('(prefers-reduced-motion: reduce), (max-height: 530px)');
  const root = document.documentElement;
  let frame;
  function draw() {
    frame = null;
    const viewport = root.clientHeight;
    const sizes = scenes.map(({element, pin}) => [element.getBoundingClientRect(), pin?.offsetHeight]);
    scenes.forEach(({render}, index) => render(sizes[index][0], viewport, sizes[index][1]));
  }
  function request() {
    if (!frame && !simple.matches) frame = requestAnimationFrame(draw);
  }
  function setup() {
    cancelAnimationFrame(frame);
    frame = null;
    root.classList.toggle('cinematic', !simple.matches);
    if (simple.matches) fallback();
    else draw();
  }
  const observer = new ResizeObserver(request);
  scenes.forEach(({element}) => observer.observe(element));
  simple.addEventListener('change', setup);
  addEventListener('scroll', request, {passive:true});
  addEventListener('resize', request);
  addEventListener('pageshow', request);
  setup();
}

// Keep changing variables scoped to the scene that consumes them.
export function layers(element, values) {
  for (const [name, value] of Object.entries(values)) {
    const property = '--' + name;
    const next = value.toFixed(4);
    if (element.style.getPropertyValue(property) !== next) element.style.setProperty(property, next);
  }
}
