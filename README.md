# MogMyURL

MogMyURL makes your website worth showing off. The goal is to turn a live site into a polished device mockup or animated showcase for a portfolio, social post, or client presentation.

![MogMyURL Showcase](public/assets/mogmyurl-showcase-silent.webp)

**Smooth Showcase** turns a public website into a silent device video. Paste a URL on the homepage or choose a source in the editor, pick a length and select **Record**.

- **10s, 20s (default) or 40s** capture the opening of the selected page. The camera holds on the hero and the page scrolls with a gentle start and finish. Longer presets travel farther. On a short page, the capture includes its own animations and any available scroll.
- **Full site** measures both layouts, scrolls to the bottom and follows public links found on the same origin, up to 12 pages or 5 minutes. It skips query links, common account actions and unreachable destinations. It cannot guarantee coverage of unlinked, protected or infinite content.
- **Choose or drop a recording** imports an MP4, MOV or WebM up to 250 MB and five minutes. The editor checks the displayed orientation after rotation. Portrait uploads use the phone, landscape uploads use the laptop, and square uploads can use either one. The paired layout requires the two responsive recordings produced from a URL. Changing the output aspect ratio leaves those choices intact.

Playwright opens desktop and mobile layouts separately in Chromium with GPU acceleration where available. It waits for assets and hides common consent banners where possible. FFmpeg encodes the screens during capture. The preview uses H.264 MP4 where supported and VP9 WebM otherwise.

Arrange the devices, choose a solid color or gradient and set the output aspect ratio. **Device entrance** controls the opening movement independently of the longer camera move. Select Soft rise, Glide in, Pivot reveal or None. The entrance lasts up to 1.4 seconds. Reduced motion defaults to None. Scrub, replay or expand the preview to check the result.

**Export MP4** uses the stored recording length and composites the device artwork at 30 fps in H.264 with 1,920 pixels on the long edge. The camera button saves one frame as a PNG at 3,840 pixels on the long edge. Neither export revisits the site. The editor retries interrupted progress checks without starting a duplicate render.

Cancel or retry from the editor. Select the site name to record again with another duration or source. Editor settings last until you leave the page. Performance varies with hardware, page effects and network speed.

**Website recorder.** The separate recorder creates a downloadable MP4 walkthrough of up to 12 pages without the device frames.

Express serves the local interface. One recording or render runs at a time. Under `output/showcases/<job-id>/`, the studio stores a job manifest and the encoded screen tracks and thumbnail, or the rendered MP4. Failed and cancelled jobs discard incomplete media. The server checks for interrupted jobs at startup and removes studio files older than 24 hours at startup and hourly. Downloaded copies stay in your chosen location.

## Requirements

- Node.js 20.3 or newer (or Docker)
- FFmpeg with `libvpx-vp9` and `libx264`, and FFprobe on `PATH`
- A modern browser with H.264 MP4 or VP9 WebM playback support
- Internet access to install Chromium and to browse the public website

## Quick Start (Clone & Run)

For the original interface typography, download [Satoshi from Fontshare](https://www.fontshare.com/fonts/satoshi) and copy `Fonts/WEB/fonts/Satoshi-Variable.woff2` from its package into `public/assets/`. This webfont is excluded from Git. Without it the UI falls back to a system sans-serif. Instrument Serif and the logo outlines are included.

Clone the repository and install dependencies:

```bash
git clone https://github.com/prayagupa23/MogMyURL.git
cd MogMyURL
npm install
npx playwright install chromium
```

Install FFmpeg & FFprobe:
- **Windows (PowerShell):** `winget install Gyan.FFmpeg` (then close and reopen PowerShell)
- **macOS (Homebrew):** `brew install ffmpeg`
- **Ubuntu / Debian:** `sudo apt-get update && sudo apt-get install -y ffmpeg`

Confirm FFmpeg is available:

```bash
ffmpeg -version
ffprobe -version
```

### Run with Docker (optional)

```bash
docker build -t mogmyurl .
docker run --rm -p 3000:3000 --shm-size=1gb mogmyurl
```

## Start MogMyURL

```powershell
npm start
```

Open the [homepage](http://127.0.0.1:3000) to create a showcase. For an MP4 walkthrough, open [Recorder](http://127.0.0.1:3000/recorder.html), enter a public website URL, and select **Record my website**. Set a different local port in PowerShell if needed:

```powershell
$env:PORT = "3100"
npm start
```

The separate recorder saves its finished walkthrough as `output\<recording-id>.mp4` and offers a download on the completion screen. Temporary browser video files are removed after conversion.

## What the separate multi-page recorder captures

- Starts from the supplied URL, checks common sitemap locations, and follows same-origin links.
- Records up to 12 pages sequentially in one Playwright video context.
- Waits for pages to settle, scrolls to encourage lazy content to load, and gently hovers common navigation and button elements.
- Preserves normal CSS and JavaScript animations. The video is captured at 1440 × 900 and converted to H.264 MP4.
- Limits a recording to about 10 minutes. A page that fails to load is skipped so the rest of the site can still be recorded.

This is a best-effort tour of the normal public browsing experience, not a capture of every interactive state. It does not click arbitrary controls, submit forms, record browser audio, sign in, or bypass CAPTCHAs, paywalls, or other access restrictions. Please respect the website owner's permission and terms.

MogMyURL listens on `127.0.0.1`. The recorder and screenshot capture check HTTP(S) destinations for local/private network addresses. Use the app locally and only capture sites you have permission to use.

## Troubleshooting

- **`FFmpeg was not found`**: install FFmpeg with `winget install Gyan.FFmpeg`, reopen PowerShell, then run `ffmpeg -version`.
- **Chromium is missing**: run `npx playwright install chromium`.
- **A URL is rejected**: MogMyURL only records publicly reachable websites and blocks local or private network addresses.
- **A site has no sitemap**: the recorder falls back to same-origin links found on its pages.
- **A page is missing**: pages that block browsing, fail to load, or are not linked or listed in a sitemap may not appear in the recording.

Run the focused automated tests with:

```bash
npm test
```

## Sample Output & Licenses

- Sample exported showcase: [demo/linear-showcase.mp4](demo/linear-showcase.mp4)
- Copyright & third-party licenses: [licenses.md](licenses.md)
