// One browser/encoder workload at a time across the local Express process.
let busy = false;

export function reserveWorker() {
  if (busy) return null;
  busy = true;
  return () => { busy = false; };
}
