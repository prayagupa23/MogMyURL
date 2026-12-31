import assert from 'node:assert/strict';
import { once } from 'node:events';
import http from 'node:http';
import test from 'node:test';
import { chromium } from 'playwright';
import { captureWebsite, renderPng, validScene } from '../src/mockup.js';

const scene = {
  device:'pair', flip:false, ratio:'16:9', scale:100, x:0, y:0, angle:0,
  shadow:80, motion:'push', fraction:0, background:'#dddddd',
};

test('only allow supported mockup settings and embedded raster sources', () => {
  assert.ok(validScene({...scene, sample:0}));
  assert.ok(!validScene({...scene, sample:0, scale:1000}));
  assert.ok(!validScene({...scene, sample:0, ratio:'constructor'}));
  assert.ok(!validScene({...scene, images:['https://example.com/test.png']}));
  assert.ok(!validScene({...scene, images:['data:image/svg+xml;base64,AAAA']}));
});

test('website capture rejects private addresses before launching a browser', async () => {
  await assert.rejects(captureWebsite('http://127.0.0.1/', AbortSignal.timeout(3000)), /private network/);
});

test('capture responsive layouts and render the exact same screenshots in a 4K mockup', async () => {
  const site = http.createServer((req,res) => {
    res.writeHead(200, {'Content-Type':'text/html', 'X-Frame-Options':'DENY'});
    res.end(`<!doctype html><meta name="viewport" content="width=device-width">
      <style>body{background:#276792}@media(max-width:600px){body{background:#ef9438}}</style>`);
  }).listen(0,'127.0.0.1');
  await once(site, 'listening');
  const url = 'http://127.0.0.1:' + site.address().port;
  const signal = AbortSignal.timeout(60000);
  let images;
  try {
    images = await captureWebsite(url, signal, async raw => {
      assert.equal(new URL(raw).origin, url);
    });
  } finally {
    site.close();
  }

  const state = {...scene,images};
  assert.ok(validScene(state));
  const png = await renderPng(state,signal);
  assert.equal(png.toString('ascii',1,4),'PNG');
  assert.equal(png.readUInt32BE(16),3840);
  assert.equal(png.readUInt32BE(20),2160);
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    const pixels = await page.evaluate(async data => {
      const img = new Image();
      img.src = 'data:image/png;base64,' + data;
      await img.decode();
      const ctx = document.createElement('canvas').getContext('2d');
      return [[.02,.02],[.4,.5],[.82,.6]].map(([x,y]) => {
        ctx.drawImage(img,img.width*x,img.height*y,1,1,0,0,1,1);
        return [...ctx.getImageData(0,0,1,1).data];
      });
    },png.toString('base64'));
    assert.deepEqual(pixels, [[221,221,221,255],[39,103,146,255],[239,148,56,255]]);
  } finally {
    await browser.close();
  }
});
