// Shared by the editor, the offline Chromium renderer and the FFmpeg projection.
export const gradients = {
  Pearl:'linear-gradient(135deg,#fafafa 5%,#e2e4e8 52%,#b0b6c0)',
  Mist:'radial-gradient(ellipse at 18% 8%,#fafcff,transparent 70%),linear-gradient(130deg,#b4cbe6,#d6d4eb 64%,#adaaca)',
  Dusk:'linear-gradient(145deg,#292a39,#665b83 60%,#d7a69b)',
  Apricot:'radial-gradient(ellipse at 82% 0%,#fff6d9,transparent 73%),linear-gradient(125deg,#f7ddd1,#e99f95)',
  Sage:'linear-gradient(135deg,#e8eee2,#aec6ba 52%,#748f93)',
  Tide:'linear-gradient(145deg,#c3e9ee,#6492b4 55%,#22324c)',
  Ink:'radial-gradient(ellipse at 50% 10%,#464852,#1e2027 60%,#0c0d10)',
};

// Offset in fractions of scene width/height, zoom delta and Y rotation in degrees.
export const entrances = {
  none:  {x:0,y:0,zoom:0,turn:0},
  rise:  {x:0,y:.085,zoom:-.07,turn:4},
  glide: {x:-.065,y:.025,zoom:-.035,turn:-10},
  reveal:{x:.028,y:0,zoom:.065,turn:12},
};

export const entranceSeconds = duration => Math.min(1.4,duration*.65);

// A single uploaded video cannot provide two responsive layouts.
export function compatibleDevice(source,device) {
  if (!source?.upload) return true;
  if (device === 'pair') return false;
  if (source.square) return true;
  return device === (source.portrait ? 'phone' : 'laptop');
}
