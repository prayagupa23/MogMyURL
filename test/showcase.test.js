import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import express from 'express';
import { chromium } from 'playwright';
import { createShowcaseRouter } from '../src/routes/showcase.js';
import { mockupRouter } from '../src/routes/mockup.js';
import { compatibleDevice } from '../public/finishes.js';
import { validScene } from '../src/mockup.js';

test('device availability follows the displayed aspect ratio of uploads only',() => {
  const enabled = source => ['laptop','phone','pair'].filter(layout => compatibleDevice(source,layout));
  assert.deepEqual(enabled({upload:true,portrait:true}),['phone']);
  assert.deepEqual(enabled({upload:true,portrait:false}),['laptop']);
  assert.deepEqual(enabled({upload:true,square:true}),['laptop','phone']);
  assert.deepEqual(enabled({url:'https://example.org'}),['laptop','phone','pair']);
});

const scene = {ratio:'16:9',device:'pair',flip:false,background:'#ffffff',scale:100,shadow:80,
  motion:'push',x:0,y:0,angle:0,gradient:'Mist',entrance:'rise',sample:0,fraction:0};

test('only named gradients and entrance effects can reach the renderer',() => {
  assert.ok(validScene(scene));
  assert.ok(!validScene({...scene,gradient:'url(https://example.com)'}));
  assert.ok(!validScene({...scene,entrance:'constructor'}));
});

async function studio(t,fixture=false) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(),'mog-showcase-'));
  const app = express();
  const server = app.listen(0,'127.0.0.1');
  await once(server,'listening');
  const origin = 'http://127.0.0.1:'+server.address().port;
  const validate = fixture ? async raw => {
    const url = new URL(raw);
    assert.equal(url.origin,origin);
    return url;
  } : undefined;
  app.use('/api',mockupRouter);
  app.use(express.json({limit:'4kb'}));
  app.use('/api/showcases',createShowcaseRouter({root,validate}));
  app.get('/first',(req,res) => res.send('<a href="/second">Next</a><a href="/first">Home</a>'));
  app.get('/second',(req,res) => res.send('<div style="height:200vh;background:linear-gradient(red,green)">Second</div>'));
  app.get('/fixture',(req,res) => res.send(`<!doctype html>
    <meta name="viewport" content="width=device-width">
    <style>
      body{margin:0;background:#ef2828}section{height:100vh}
      section:last-child{background:#2233ee}
      @media(max-width:600px){body{background:#22ee44}}
      #cookie-banner{position:fixed;inset:0;background:black}
    </style>
    <main><section></section><section></section><section></section></main>
    <div id="cookie-banner">Consent</div>`));
  app.use(express.static('public'));
  t.after(async () => {
    server.close();
    await fs.rm(root,{recursive:true,force:true});
  });
  const api = origin+'/api/showcases/';
  const start = (url=origin+'/fixture') => fetch(api,{method:'POST',
    headers:{'Content-Type':'application/json'},body:JSON.stringify({url})});
  async function wait(id,until=job => job.status !== 'running') {
    for (let i=0;i<600;i++) {
      const job = await (await fetch(api+id)).json();
      if (until(job)) return job;
      await delay(100);
    }
    assert.fail('Job timed out');
  }
  return {root,origin,api,start,wait};
}

test('studio rejects local targets and unknown media paths',async t => {
  const {start,wait,api} = await studio(t);
  const {id} = await (await start()).json();
  const job = await wait(id);
  assert.equal(job.status,'failed');
  assert.match(job.error,/private network/);
  assert.equal((await fetch(api+id+'/job.json')).status,404);
  assert.equal((await fetch(api+'bad-id')).status,404);
});

test('cancellation releases the shared worker and removes partial media',async t => {
  const {start,wait,root,api} = await studio(t,true);
  const {id} = await (await start()).json();
  assert.equal((await start()).status,409);
  await wait(id,job => job.stage === 'Recording showcase');
  assert.equal((await fetch(api+id,{method:'DELETE'})).status,204);
  assert.equal((await wait(id)).status,'cancelled');
  assert.deepEqual(await fs.readdir(path.join(root,id)),['job.json']);
  const retry = await start();
  assert.equal(retry.status,202);
  const next = await retry.json();
  await fetch(api+next.id,{method:'DELETE'});
  assert.equal((await wait(next.id)).status,'cancelled');
});

test('editor records, scrubs and downloads a composed MP4 from both responsive views',{timeout:180000},async t => {
  const {origin,api} = await studio(t,true);
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({reducedMotion:'reduce'});
  await page.goto(origin+'/editor.html');
  await page.click('#source');
  await page.fill('[name=website]',origin+'/fixture');
  await page.check('input[name=length][value="10"]');
  await page.click('.url-form button');
  await page.waitForSelector('video',{timeout:85000});
  const videos = page.locator('video');
  assert.equal(await page.locator('.toolbar [data-device]:enabled').count(),3);
  assert.deepEqual(await videos.evaluateAll(media => media.map(v => [v.duration,v.paused])),[[10,true],[10,true]]);
  assert.deepEqual(await videos.evaluateAll(media => media.map(v => v.videoWidth)),[1440,780]);
  const track = await videos.first().getAttribute('src');
  const id = track.split('/').at(-2);
  assert.equal((await fetch(api+id+'/job.json')).status,404);
  assert.equal((await fetch(api+id+'/export',{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({duration:10000})})).status,400);
  await page.locator('#seek').fill('5');
  assert.deepEqual(await videos.evaluateAll(media => media.map(v => v.currentTime)),[5,5]);
  const still = page.waitForEvent('download');
  await page.click('#still');
  const png = await fs.readFile(await (await still).path());
  assert.equal(png.readUInt32BE(16),3840);
  await page.click('#restart');
  await page.waitForFunction(() => document.querySelector('video').currentTime > .1);
  await page.click('#play');
  assert.equal(await page.inputValue('#duration'),'10');
  await page.selectOption('#motion','still');
  await page.click('#export');
  await page.waitForFunction(() => document.querySelector('#stage').textContent === 'Rendering showcase');
  await page.click('#cancel-capture');
  await page.waitForSelector('#capture',{state:'hidden'});
  const download = page.waitForEvent('download',{timeout:100000});
  await page.click('#export');
  const file = await download;
  assert.match(file.suggestedFilename(),/-pair-16x9\.mp4$/);
  const mp4 = await file.path();
  const bytes = await fs.readFile(mp4);
  assert.equal(bytes.toString('ascii',4,8),'ftyp');
  // Inspect the actual MP4, including the white canvas outside the screens.
  const pixels = execFileSync('ffmpeg',['-v','error','-i',mp4,'-vf','fps=1,scale=160:90',
    '-pix_fmt','rgb24','-f','rawvideo','pipe:1']);
  assert.equal(pixels.length,10*160*90*3);
  function pixel(frame,x,y) {
    const offset = 3*(frame*160*90+y*160+x);
    return [...pixels.subarray(offset,offset+3)];
  }
  assert.ok(pixel(0,3,3).every(n => n > 235));
  assert.ok(pixel(0,64,45)[0] > 200);
  assert.ok(pixel(0,131,54)[1] > 200);
  assert.ok(pixel(9,64,45)[2] > 200);
  assert.ok(pixel(9,131,54)[2] > 200);
});

test('full tour visits each internal page once and measures its duration',async t => {
  const {api,origin,wait} = await studio(t,true);
  const start = mode => fetch(api,{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({url:origin+'/first',mode})});
  assert.equal((await start(99)).status,400);
  const {id} = await (await start('full')).json();
  const job = await wait(id);
  assert.equal(job.status,'complete',job.error);
  assert.equal(job.pages,2);
  assert.ok(job.duration >= 10);
});

test('a rotated MP4 locks to phone through reset and history, and exports with a gradient',async t => {
  const {origin,root,api} = await studio(t,true);
  const input = path.join(root,'demo.mp4');
  const landscape = path.join(root,'landscape.mp4');
  execFileSync('ffmpeg',['-v','error','-f','lavfi','-i','testsrc2=size=480x240:rate=30','-frames:v','64','-c:v','libx264',landscape]);
  execFileSync('ffmpeg',['-v','error','-display_rotation','90','-i',landscape,'-c','copy',input]);
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({reducedMotion:'reduce'});
  await page.goto(origin+'/editor.html');
  await page.click('#source');
  await page.setInputFiles('#file',input);
  await page.waitForSelector('.phone video');
  assert.equal(Number(await page.inputValue('#duration')),64/30);
  assert.equal(await page.locator('.scene').getAttribute('data-device'),'phone');
  const buttons = page.locator('.toolbar [data-device]:enabled');
  assert.deepEqual(await buttons.evaluateAll(els => els.map(b => b.dataset.device)),['phone']);
  const id = (await page.locator('video').getAttribute('src')).split('/').at(-2);
  for (const device of ['laptop','pair']) {
    const denied = await fetch(api+id+'/export',{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({...scene,device,duration:64/30})});
    assert.equal(denied.status,400);
  }
  await page.click('#undo');
  assert.equal(await buttons.count(),3);
  await page.click('#redo');
  await page.waitForSelector('.phone video');
  await page.click('button[type=reset]');
  assert.equal(await page.locator('.scene').getAttribute('data-device'),'phone');
  assert.equal(await buttons.count(),1);
  await page.click('[aria-label="Mist gradient"]');
  await page.selectOption('#entrance','glide');
  const start = await page.locator('.scene').evaluate(el => el.style.transform);
  await page.locator('#seek').fill('1.8');
  assert.notEqual(await page.locator('.scene').evaluate(el => el.style.transform),start);
  await page.selectOption('#motion','orbit');
  // Simulate a lost status response while FFmpeg keeps running.
  await page.route(/\/api\/showcases\/[0-9a-f-]{36}$/,route => route.abort(),{times:1});
  const download = page.waitForEvent('download',{timeout:90000});
  await page.click('#export');
  const file = await download;
  assert.equal(file.suggestedFilename(),'demo-phone-16x9.mp4');
  const mp4 = await file.path();
  const frames = execFileSync('ffprobe',['-v','error','-select_streams','v:0','-show_entries','stream=nb_frames',
    '-of','csv=p=0',mp4],{encoding:'utf8'});
  assert.equal(Number(frames.trim()),64);
  const pixels = execFileSync('ffmpeg',['-v','error','-i',mp4,'-vf','scale=160:90',
    '-frames:v','1','-pix_fmt','rgb24','-f','rawvideo','pipe:1']);
  assert.ok(pixels[0]-pixels.at(-3)>20);
  await page.click('#close-result');
  await page.click('#source');
  await page.setInputFiles('#file',landscape);
  await page.waitForSelector('.laptop video');
  assert.deepEqual(await buttons.evaluateAll(els => els.map(b => b.dataset.device)),['laptop']);
});
