const base = '/api/showcases/';

async function json(url,options) {
  const response = await fetch(url,options).catch(() => {
    throw Object.assign(new Error('Lost connection to MogMyURL. Check that the local server is running and retry.'),{transient:true});
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok || !result.id) {
    const error = new Error(result.error || 'Could not start the job. Restart the local server and retry.');
    error.transient = response.status >= 500;
    throw error;
  }
  return result;
}

export const format = document.createElement('video').canPlayType('video/mp4; codecs="avc1.640028"') ? 'mp4' : 'webm';

export async function runJob(path,body,signal,update) {
  // Always get the ID, even if Cancel was pressed while creating the job.
  const file = body instanceof File;
  const type = file && ({mp4:'video/mp4',webm:'video/webm',mov:'video/quicktime'})[body.name.split('.').pop().toLowerCase()];
  let job = await json(base+path,file ? {
    method:'POST',headers:{'Content-Type':type || body.type},body,signal,
  } : {
    method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),
    signal:AbortSignal.timeout(15000),
  });
  const url = base+job.id;
  let cancelling;
  const cancel = () => {
    cancelling ??= fetch(url,{method:'DELETE',keepalive:true,signal:AbortSignal.timeout(8000)}).catch(() => {});
  };
  signal.addEventListener('abort',cancel,{once:true});
  window.addEventListener('pagehide',cancel);
  try {
    if (signal.aborted) cancel();
    signal.throwIfAborted();
    let retries = 0;
    while (job.status === 'running') {
      update(retries ? 'Reconnecting to job' : job.stage,job.progress);
      await new Promise(resolve => setTimeout(resolve,350*2**retries));
      signal.throwIfAborted();
      try {
        job = await json(url,{signal});
        retries = 0;
      } catch (error) {
        // A dropped poll should not strand an otherwise successful long export.
        if (signal.aborted || !error.transient || ++retries > 4) throw error;
      }
    }
    if (job.status !== 'complete') throw new Error(job.error || 'Please retry.');
    return {...job,path:url+'/'};
  } finally {
    signal.removeEventListener('abort',cancel);
    window.removeEventListener('pagehide',cancel);
    await cancelling;
  }
}

export function frameImage(video,width=video.videoWidth) {
  const surface = document.createElement('canvas');
  surface.width = width;
  surface.height = Math.round(width*video.videoHeight/video.videoWidth);
  surface.getContext('2d').drawImage(video,0,0,surface.width,surface.height);
  return surface.toDataURL(width === video.videoWidth ? 'image/png' : 'image/jpeg');
}
