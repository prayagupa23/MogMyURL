const form = document.querySelector('#record-form');
const input = document.querySelector('#website-url');
const button = document.querySelector('#record-button');
const progressPanel = document.querySelector('#progress-panel');
const progressMessage = document.querySelector('#progress-message');
const progressCount = document.querySelector('#progress-count');
const progressBar = document.querySelector('#progress-bar');
const progressDetail = document.querySelector('#progress-detail');
const resultPanel = document.querySelector('#result-panel');
const downloadButton = document.querySelector('#download-button');
const errorMessage = document.querySelector('#error-message');

function setProgress(job) {
  progressPanel.hidden = false;
  progressMessage.textContent = job.message || 'Recording your website…';
  progressDetail.textContent = job.stage === 'discovering'
    ? 'Mapping pages from the sitemap and internal links.'
    : job.stage === 'processing'
      ? 'Converting your recording to a high-quality MP4.'
      : 'This can take a little while for larger websites.';
  const hasCount = Number.isFinite(job.current) && Number.isFinite(job.total) && job.total > 0;
  progressCount.textContent = hasCount ? `${Math.min(job.current + 1, job.total)} / ${job.total}` : '';
  progressBar.classList.toggle('is-indeterminate', !hasCount);
  if (hasCount) progressBar.style.width = `${Math.max(8, Math.round((job.current / job.total) * 100))}%`;
  else progressBar.style.width = '';
}

async function readJson(response) {
  const body = await response.json();
  if (!response.ok) throw new Error(body.error || 'Something went wrong. Please try again.');
  return body;
}

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  errorMessage.hidden = true;
  resultPanel.hidden = true;
  if (!input.reportValidity()) return;

  let parsed;
  try {
    parsed = new URL(input.value.trim());
  } catch {
    parsed = null;
  }
  if (!parsed || !['http:', 'https:'].includes(parsed.protocol)) {
    errorMessage.textContent = 'Please use a website URL beginning with http:// or https://.';
    errorMessage.hidden = false;
    return;
  }

  button.disabled = true;
  button.querySelector('.button-label').textContent = 'Starting…';
  setProgress({ stage: 'starting', message: 'Checking your website…' });
  try {
    const started = await readJson(await fetch('/api/record', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ url: input.value.trim() }),
    }));

    while (true) {
      await new Promise((resolve) => setTimeout(resolve, 900));
      const job = await readJson(await fetch(`/api/record/${encodeURIComponent(started.id)}`));
      setProgress(job);
      if (job.status === 'failed') throw new Error(job.error || 'The recording could not be completed.');
      if (job.status === 'complete') {
        progressPanel.hidden = true;
        resultPanel.hidden = false;
        downloadButton.href = job.downloadUrl;
        break;
      }
    }
  } catch (error) {
    progressPanel.hidden = true;
    errorMessage.textContent = error.message || 'Something went wrong. Please try again.';
    errorMessage.hidden = false;
  } finally {
    button.disabled = false;
    button.querySelector('.button-label').textContent = 'Record my website';
  }
});
