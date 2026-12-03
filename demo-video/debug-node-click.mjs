// Debug: why doesn't clicking a graph node open its details?
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import { spawn } from 'node:child_process';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const proxyProc = spawn('node', [path.join(HERE, 'local-proxy.mjs')], { stdio: 'ignore' });
await sleep(1000);
const policyFile = path.join(HERE, 'webgl-policy.txt');
const policySha = crypto.createHash('sha256').update(fs.readFileSync(policyFile)).digest('hex');
const browser = await chromium.launch({ executablePath: '/opt/meta-chromium/chrome', headless: true,
  args: ['--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage', '--ignore-certificate-errors',
    '--proxy-server=http://127.0.0.1:18080',
    `--hatch-webgl-allowed-domains-file=${policyFile}`, `--hatch-webgl-allowed-domains-sha256=${policySha}`] });
const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
const page = await ctx.newPage();
await page.goto('https://sunkaiyang-m.github.io/graph-tutor/', { waitUntil: 'domcontentloaded' });
await page.locator('#btn-sample').click();
await page.waitForFunction(() => document.getElementById('syllabus-input').value.length > 500);
await page.locator('#btn-run').click();
await page.waitForFunction(() => document.getElementById('pipeline-status').textContent.includes('Pipeline complete'), null, { timeout: 30000 });
await page.locator('#btn-zoom-reset').click();
await sleep(800);
for (let i = 0; i < 3; i++) { await page.locator('#btn-zoom-in').click(); await sleep(300); }

const info = await page.evaluate(() => {
  const titles = [...document.querySelectorAll('#graph-viewport g.graph-node title')];
  const t = titles.find((el) => el.textContent.startsWith('Modbus通信协议'));
  if (!t) return { found: false };
  const g = t.parentElement;
  const r = g.getBoundingClientRect();
  const cx = r.x + r.width / 2, cy = r.y + r.height / 2;
  const at = document.elementFromPoint(cx, cy);
  const chain = [];
  let el = at;
  while (el && chain.length < 6) { chain.push(el.tagName + '.' + (el.className?.baseVal ?? el.className ?? '')); el = el.parentElement; }
  const vp = document.querySelector('#graph-viewport').getAttribute('transform');
  return { found: true, rect: { x: +r.x.toFixed(1), y: +r.y.toFixed(1), w: +r.width.toFixed(1), h: +r.height.toFixed(1) }, cx: +cx.toFixed(1), cy: +cy.toFixed(1), atPoint: chain, viewportTransform: vp };
});
console.log('node info:', JSON.stringify(info, null, 2));

// Record what events fire when we click the node.
await page.evaluate(() => {
  window.__evLog = [];
  const log = (e) => {
    const t = e.target;
    window.__evLog.push(`${e.type} target=${t.tagName}.${(t.className?.baseVal ?? t.className ?? '')} currentTarget=${e.currentTarget === document ? 'document' : e.currentTarget.tagName}`);
  };
  for (const type of ['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'click']) {
    document.addEventListener(type, log, true);
  }
});
await page.mouse.move(info.cx, info.cy);
await sleep(200);
await page.mouse.down();
await sleep(150);
await page.mouse.up();
await sleep(800);
const evLog = await page.evaluate(() => window.__evLog);
console.log('events on mouse click at node center:');
console.log(evLog.join('\n'));
console.log('panel after click:', JSON.stringify(await page.evaluate(() => document.getElementById('tab-node-panel').innerText.slice(0, 120))));
console.log('selected g present:', await page.evaluate(() => !!document.querySelector('g.graph-node.selected')));
await browser.close();
proxyProc.kill();
