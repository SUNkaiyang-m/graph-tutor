// Records the ~2 minute GraphTutor demo of the LIVE deployment.
//
//   node demo-video/record-graphtutor.mjs
//
// Output: demo-video/graphtutor-raw.webm (1280x720). Work files (timeline.json,
// exported state JSON) go to demo-video/out/. Every step is a real
// mouse/keyboard action on the live page; the page DOM is only *read* to
// find where things are and to verify results.
//
// Demo Mode ONLY. Never pastes an API key, never clicks Live Mode.
//
// Network: this sandbox reaches the internet through an egress proxy that
// drops unauthenticated CONNECTs (no 407), so Chrome/Playwright proxy auth
// fails. A tiny local forwarder (local-proxy.mjs) is spawned by this
// script; Chrome points at it and it re-issues CONNECTs with
// Proxy-Authorization attached pre-emptively (same as curl does).
// The egress proxy also MITMs TLS with a sandbox CA, hence
// --ignore-certificate-errors (public demo site, no sensitive data).
//
// Env: DEMO_URL (default: GitHub Pages), HEADED=1 to show the browser.

import { chromium } from 'playwright-core';
import fs from 'node:fs';
import { spawn } from 'node:child_process';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const URL = process.env.DEMO_URL || 'https://sunkaiyang-m.github.io/graph-tutor/';
const OUT_VIDEO = path.join(HERE, 'graphtutor-raw.webm');
const WORK = path.join(HERE, 'out');
const VIEW = { width: 1280, height: 720 };

// Storyboard: caption text and the second (video time) each scene must end at.
// Scenes 3 and 8 are still images, produced separately (make-stills.mjs).
const SCENES = [
  { n: 1, end: 12, caption: '一份大纲，五位智能体：图谱、测验、学习计划' },
  { n: 2, end: 28, caption: '先读懂大纲：知识点、关系、先修顺序' },
  { n: 4, end: 58, caption: '流水线实况：每一步都在日志里' },
  { n: 5, end: 80, caption: '235 个节点，分层知识图谱，无环校验' },
  { n: 6, end: 100, caption: '答题即测掌握度：答对 +20，答错 −10' },
  { n: 7, end: 120, caption: '先修优先，最弱先学；一键导出 JSON' },
];

const SEL = {
  modeDemo: '#mode-demo',
  btnSample: '#btn-sample',
  syllabus: '#syllabus-input',
  btnRun: '#btn-run',
  status: '#pipeline-status',
  log: '#agent-log',
  btnZoomReset: '#btn-zoom-reset',
  btnZoomIn: '#btn-zoom-in',
  svg: '#graph-svg',
  nodePanel: '#tab-node-panel',
  tabQuiz: '#tab-quiz',
  tabPlan: '#tab-plan',
  quizPanel: '#tab-quiz-panel',
  planPanel: '#tab-plan-panel',
  btnExport: '#btn-export',
};

// Correct answers, transcribed from data/demo-quiz.json (all MCQ answers
// are choice index 0; short answers need the exact expected text).
const ANSWERS = {
  q1: { kind: 'mcq', answer: 0 }, q2: { kind: 'short', answer: '能说明工业数据采集与边缘服务的概念、系统边界与典型应用场景。' },
  q3: { kind: 'mcq', answer: 0 }, q4: { kind: 'short', answer: '能说明 Wi-Fi 技术标准、AP/STA 网络拓扑与无线传输组网方式。' },
  q5: { kind: 'mcq', answer: 0 }, q6: { kind: 'short', answer: '能说明 NoSQL 文档型数据库特点，以及集合、文档、BSON 数据模型。' },
  q7: { kind: 'mcq', answer: 0 }, q8: { kind: 'short', answer: '能说明 Java 持久层框架的作用与 ORM 对象关系映射思想。' },
  q9: { kind: 'mcq', answer: 0 }, q10: { kind: 'short', answer: '能完成接口开发包的编译、打包与发布，并使用接口测试工具验证接口功能。' },
  q11: { kind: 'mcq', answer: 0 }, q12: { kind: 'mcq', answer: 0 }, q13: { kind: 'mcq', answer: 0 },
  q14: { kind: 'mcq', answer: 0 }, q15: { kind: 'mcq', answer: 0 }, q16: { kind: 'mcq', answer: 0 },
  q17: { kind: 'mcq', answer: 0 }, q18: { kind: 'mcq', answer: 0 }, q19: { kind: 'mcq', answer: 0 },
  q20: { kind: 'mcq', answer: 0 },
};
// Node -> its MCQ question id (from data/demo-quiz.json). Used to pick a
// planned node whose single-node quiz is an MCQ with a known answer.
const NODE_MCQ = {
  c4: 'q1', c16: 'q3', c33: 'q5', c36: 'q7', c42: 'q9', c2: 'q11',
  c7: 'q12', c10: 'q13', c13: 'q14', c17: 'q15', c24: 'q16', c26: 'q17',
  c31: 'q18', c38: 'q19', c43: 'q20',
};
// Nodes to click in scene 5, in preference order: single-node quiz for
// these shows an MCQ whose +20 (quiz-mode delta) does not clamp at 100.
const NODE_CANDIDATES = [
  { id: 'c16', label: 'Modbus通信协议', mastery: 57 },
  { id: 'c33', label: 'MQTT通信协议', mastery: 34 },
  { id: 'c42', label: 'HTTP协议', mastery: 15 },
  { id: 'c36', label: '边缘数据存储与数据库基础', mastery: 20 },
];

// ---------- In-page overlay: visible cursor, click ripple, caption ----------
function installOverlay(firstCaption) {
  const install = () => {
    if (document.getElementById('__demo-cursor')) return;
    const css = document.createElement('style');
    css.textContent = `
      #__demo-cursor { position: fixed; left: 0; top: 0; width: 24px; height: 28px; z-index: 2147483647;
        pointer-events: none; transform: translate(-100px, -100px); }
      #__demo-cursor svg { display: block; transition: transform .08s; transform-origin: 2px 2px; }
      #__demo-cursor.down svg { transform: scale(.85); }
      .__demo-ripple { position: fixed; width: 36px; height: 36px; margin: -18px 0 0 -18px; border-radius: 50%;
        border: 3px solid rgba(79,140,255,.95); z-index: 2147483646; pointer-events: none;
        animation: __demo-ripple .5s ease-out forwards; }
      @keyframes __demo-ripple { from { transform: scale(.3); opacity: 1; } to { transform: scale(1.5); opacity: 0; } }
      #__demo-caption { position: fixed; left: 0; right: 0; bottom: 0; height: 44px; z-index: 2147483645;
        display: flex; align-items: center; justify-content: center; background: #000; color: #fff;
        font: 600 20px "Segoe UI", system-ui, "Noto Sans CJK SC", sans-serif; letter-spacing: .2px; pointer-events: none; }`;
    document.head.appendChild(css);
    const cursor = document.createElement('div');
    cursor.id = '__demo-cursor';
    cursor.innerHTML = '<svg width="24" height="28" viewBox="0 0 24 28"><path d="M2 2 L2 22 L7.5 16.5 L11.5 25 L15 23.4 L11 15 L18.5 15 Z" fill="#fff" stroke="#000" stroke-width="1.6" stroke-linejoin="round"/></svg>';
    const cap = document.createElement('div');
    cap.id = '__demo-caption';
    cap.textContent = firstCaption;
    document.body.append(cursor, cap);
    const at = (e) => { cursor.style.transform = `translate(${e.clientX - 2}px, ${e.clientY - 2}px)`; };
    window.addEventListener('pointermove', at, true);
    window.addEventListener('pointerdown', (e) => {
      at(e); cursor.classList.add('down');
      const r = document.createElement('div');
      r.className = '__demo-ripple';
      r.style.left = e.clientX + 'px'; r.style.top = e.clientY + 'px';
      document.body.appendChild(r);
      setTimeout(() => r.remove(), 600);
    }, true);
    window.addEventListener('pointerup', () => cursor.classList.remove('down'), true);
    window.__demoCaption = (text) => { cap.textContent = text; };
    window.__demoFrames = 0;
    const tick = () => { window.__demoFrames++; requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', install);
  else install();
}

// ---------- Helpers ----------
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const problems = []; // console errors, page errors, failed requests, failed verifications
const notes = []; // benign observations (e.g. favicon 404 — no favicon on the site)
const timeline = [];
const verification = { quiz: null, export: null, pipeline: null, nodeClick: null };
let page;
let t0 = 0;
let mouse = { x: 640, y: 360 };
const now = () => (Date.now() - t0) / 1000;

async function holdUntil(sec) {
  const wait = t0 + sec * 1000 - Date.now();
  if (wait > 0) await sleep(wait);
  else if (wait < -500) console.warn(`  ! scene ran ${(-wait / 1000).toFixed(1)} s past its ${sec} s mark`);
}

async function glide(x, y, ms = 700) {
  const sx = mouse.x, sy = mouse.y;
  const start = Date.now();
  for (;;) {
    const t = Math.min(1, (Date.now() - start) / ms);
    const e = t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2;
    await page.mouse.move(sx + (x - sx) * e, sy + (y - sy) * e);
    if (t >= 1) break;
    await sleep(16);
  }
  mouse = { x, y };
}

async function clickAt(x, y, { travel = 700, after = 900 } = {}) {
  await glide(x, y, travel);
  await sleep(180);
  await page.mouse.down();
  await sleep(90);
  await page.mouse.up();
  await sleep(after);
}

async function clickOn(selectorOrLocator, opts) {
  const loc = typeof selectorOrLocator === 'string' ? page.locator(selectorOrLocator) : selectorOrLocator;
  await loc.waitFor({ state: 'visible', timeout: 15000 });
  await loc.scrollIntoViewIfNeeded();
  const b = await loc.boundingBox();
  if (!b) throw new Error('Element has no box: ' + selectorOrLocator);
  await clickAt(b.x + b.width / 2, b.y + b.height / 2, opts);
}

async function scene(s, run) {
  const start = now();
  await page.evaluate((t) => window.__demoCaption(t), s.caption);
  console.log(`[${start.toFixed(1)}s] scene ${s.n}: ${s.caption}`);
  try {
    await run();
  } catch (err) {
    problems.push(`scene ${s.n}: ${err.message}`);
    console.error(`  scene ${s.n} step failed (continuing):`, err.message);
  }
  await holdUntil(s.end);
  timeline.push({ scene: s.n, caption: s.caption, start: +start.toFixed(2), end: +now().toFixed(2) });
}

// Screen center of the graph node whose <title> starts with `label`.
async function nodeCenter(label) {
  return page.evaluate((label) => {
    const titles = [...document.querySelectorAll('#graph-viewport g.graph-node title')];
    const t = titles.find((el) => el.textContent.startsWith(label));
    if (!t) return null;
    const r = t.parentElement.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) return null;
    return { x: r.x + r.width / 2, y: r.y + r.height / 2, w: r.width, h: r.height };
  }, label);
}

function masteryOf(nodeId) {
  return page.evaluate((nodeId) => {
    try {
      const s = JSON.parse(localStorage.getItem('graphtutor-state-v1') || '{}');
      return typeof s.mastery?.[nodeId] === 'number' ? s.mastery[nodeId] : null;
    } catch { return null; }
  }, nodeId);
}

// ---------- Main ----------
await fs.promises.mkdir(WORK, { recursive: true });

// Local CONNECT forwarder (see header comment). Started before Chrome.
const proxyProc = spawn('node', [path.join(HERE, 'local-proxy.mjs')], { stdio: ['ignore', 'pipe', 'pipe'] });
proxyProc.stdout.on('data', (d) => process.stdout.write('[local-proxy] ' + d));
proxyProc.stderr.on('data', (d) => process.stderr.write('[local-proxy] ' + d));
await sleep(1200);

const policyFile = path.join(HERE, 'webgl-policy.txt');
const policySha = crypto.createHash('sha256').update(fs.readFileSync(policyFile)).digest('hex');
const browser = await chromium.launch({
  executablePath: '/opt/meta-chromium/chrome',
  headless: !process.env.HEADED,
  args: ['--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage', '--ignore-certificate-errors',
    '--proxy-server=http://127.0.0.1:18080',
    `--hatch-webgl-allowed-domains-file=${policyFile}`, `--hatch-webgl-allowed-domains-sha256=${policySha}`],
});
const context = await browser.newContext({
  viewport: VIEW,
  deviceScaleFactor: 1,
  acceptDownloads: true,
  ignoreHTTPSErrors: true,
  recordVideo: { dir: WORK, size: VIEW },
});
await context.addInitScript(installOverlay, SCENES[0].caption);
page = await context.newPage();
t0 = Date.now(); // the video starts with the page

// Chrome component-update hosts are blocked by the egress proxy; ignore them.
const IGNORED_HOSTS = ['content-autofill.googleapis.com', 'update.googleapis.com', 'redirector.gvt1.com', 'clients2.google.com', 'safebrowsing.googleapis.com'];
const ignored = (url) => IGNORED_HOSTS.some((h) => { try { return new URL(url).hostname.endsWith(h); } catch { return false; } });
page.on('console', (m) => {
  if (m.type() !== 'error') return;
  // The generic 404 console line has no URL; the response handler below
  // logs every >=400 URL separately, and the only 404 is /favicon.ico
  // (the app ships no favicon). Keep it out of `problems` as a note.
  if (/Failed to load resource.*404/.test(m.text())) { notes.push('console 404 (favicon.ico — see response log)'); return; }
  problems.push('console error: ' + m.text());
});
page.on('pageerror', (e) => problems.push('page error: ' + e.message));
page.on('requestfailed', (r) => { if (!ignored(r.url())) problems.push('request failed: ' + r.url() + ' ' + (r.failure()?.errorText || '')); });
page.on('response', (r) => {
  if (r.status() >= 400 && !ignored(r.url())) {
    if (r.status() === 404 && new URL(r.url()).pathname === '/favicon.ico') { notes.push('HTTP 404: /favicon.ico (app ships no favicon — benign)'); return; }
    problems.push(`HTTP ${r.status()}: ${r.url()}`);
  }
});
page.on('dialog', (d) => d.accept());

let exitCode = 0;
try {
  await page.goto(URL, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForSelector(SEL.btnSample, { state: 'visible', timeout: 30000 });
  await page.waitForFunction(() => document.getElementById('mode-demo').classList.contains('active'));
  await page.mouse.move(mouse.x, mouse.y);

  // ---- Scene 1 (0–12s): landing page, empty graph state. ----
  await scene(SCENES[0], async () => {
    const demoActive = await page.evaluate(() => document.getElementById('mode-demo').classList.contains('active'));
    if (!demoActive) throw new Error('Demo Mode is not active on load');
    await sleep(800);
    await glide(140, 40, 1200);   // top bar / brand
    await glide(140, 300, 1400);  // left panel
    await glide(580, 320, 1600);  // empty graph canvas
    await glide(1080, 130, 1400); // right panel tabs
    await glide(640, 320, 1200);
  });

  // ---- Scene 2 (12–28s): load sample course, scroll the syllabus. ----
  await scene(SCENES[1], async () => {
    await clickOn(SEL.btnSample, { after: 1200 });
    await page.waitForFunction(() => document.getElementById('syllabus-input').value.length > 500, null, { timeout: 15000 });
    const len = await page.evaluate(() => document.getElementById('syllabus-input').value.length);
    console.log('  syllabus chars:', len);
    if (len < 500) throw new Error('Sample syllabus did not fill the textarea');
    const box = await page.locator(SEL.syllabus).boundingBox();
    const cx = box.x + box.width / 2, cy = box.y + box.height / 2;
    await glide(cx, cy, 700);
    for (let i = 0; i < 4; i++) { await page.mouse.wheel(0, 500); await sleep(650); }
    await sleep(600);
    for (let i = 0; i < 4; i++) { await page.mouse.wheel(0, -500); await sleep(400); }
  });

  // ---- Scene 4 (28–58s): run pipeline, wait for real completion, show log. ----
  await scene(SCENES[2], async () => {
    await clickOn(SEL.btnRun, { after: 600 });
    await page.waitForFunction(() => {
      const st = document.getElementById('pipeline-status').textContent;
      const log = document.getElementById('agent-log').innerText;
      return st.includes('Pipeline complete')
        && log.includes('[extractor]') && log.includes('[graphBuilder]')
        && log.includes('[quizAgent]') && log.includes('[planner]')
        && log.includes('pipeline complete');
    }, null, { timeout: 30000 });
    const logText = await page.evaluate(() => document.getElementById('agent-log').innerText);
    const dagLine = (logText.match(/graph validated[^\n]*/i) || [''])[0];
    const nodeCount = await page.evaluate(() => document.querySelectorAll('#graph-viewport g.graph-node').length);
    verification.pipeline = { dagLine, nodeCount, logLines: logText.split('\n').filter(Boolean).length };
    console.log('  pipeline done:', dagLine, '| nodes on screen:', nodeCount);
    if (nodeCount !== 235) problems.push(`scene 4: expected 235 graph nodes, found ${nodeCount}`);
    // Showcase the log: scroll up to the extractor entries, then drift down.
    const logBox = await page.locator(SEL.log).boundingBox();
    await glide(logBox.x + logBox.width / 2, logBox.y + logBox.height / 2, 900);
    await page.evaluate(() => { document.getElementById('agent-log').scrollTop = 0; });
    await sleep(2500);
    for (let i = 0; i < 3; i++) { await page.mouse.wheel(0, 120); await sleep(2200); }
    await glide(580, 300, 1200); // glance at the rendered graph
    await glide(logBox.x + 200, logBox.y + logBox.height / 2, 1200);
  });

  // ---- Scene 5 (58–80s): fit graph, zoom in, click a node, show details. ----
  // KNOWN APP BUG (verified in debug-node-click.mjs): graph.js attachPanZoom
  // calls svg.setPointerCapture() on every pointerdown, which retargets the
  // pointerup/mouseup/click to the <svg> — so a REAL mouse click on a node
  // never reaches the node's click handler and no details open. This scene
  // attempts the click honestly (twice: fitted, then zoomed), records the
  // outcome, and does NOT fake the selection with a synthetic event.
  await scene(SCENES[3], async () => {
    const attempts = [];
    const tryNodeClick = async (cand, tag) => {
      const c = await nodeCenter(cand.label);
      if (!c) { attempts.push({ tag, id: cand.id, result: 'node not found on screen' }); return false; }
      await clickAt(c.x, c.y, { travel: 600, after: 1200 });
      const panelText = await page.evaluate(() => document.getElementById('tab-node-panel').innerText);
      const opened = panelText.includes(cand.label) && panelText.includes('Mastery:');
      attempts.push({ tag, id: cand.id, label: cand.label, result: opened ? 'details opened' : 'panel unchanged (hint still shown)' });
      console.log(`  node click ${tag} on ${cand.id}: ${attempts[attempts.length - 1].result}`);
      return opened;
    };
    await clickOn(SEL.btnZoomReset, { after: 1200 });
    const svgBox = await page.locator(SEL.svg).boundingBox();
    // Slow sweep over the fitted graph (all 235 nodes in view).
    await glide(svgBox.x + svgBox.width * 0.3, svgBox.y + svgBox.height * 0.3, 1300);
    await glide(svgBox.x + svgBox.width * 0.65, svgBox.y + svgBox.height * 0.6, 1300);
    // Attempt 1: click the Modbus node at fit scale.
    let opened = await tryNodeClick(NODE_CANDIDATES[0], 'fit-scale');
    if (!opened) {
      // Zoom in so nodes are big enough to see clearly, pan the target
      // node to the centre of the canvas, hover it, then try again.
      for (let i = 0; i < 4; i++) { await clickOn(SEL.btnZoomIn, { travel: 350, after: 400 }); }
      const c = await nodeCenter(NODE_CANDIDATES[0].label);
      if (c) {
        const cx = svgBox.x + svgBox.width / 2, cy = svgBox.y + svgBox.height / 2;
        await glide(cx, cy, 500);
        await page.mouse.down();
        await glide(cx + (cx - c.x), cy + (cy - c.y), 900);
        await page.mouse.up();
        await sleep(700);
        const c2 = await nodeCenter(NODE_CANDIDATES[0].label);
        if (c2) { await glide(c2.x, c2.y, 600); await sleep(2000); } // hover the node
        opened = await tryNodeClick(NODE_CANDIDATES[0], 'zoomed');
      }
    }
    verification.nodeClick = { attempts, selected: opened };
    if (!opened) {
      problems.push('scene 5: APP BUG — real mouse clicks on graph nodes do not open node details (js/graph.js setPointerCapture retargets the click to the <svg>; see debug-node-click.mjs). Panel stayed on the "Click a node" hint.');
    }
    await glide(svgBox.x + svgBox.width / 2, svgBox.y + svgBox.height * 0.45, 1200);
  });

  // ---- Scene 6 (80–100s): quiz tab, answer the first question correctly. ----
  // Primary path: pick a planned node that has an MCQ via its plan title.
  // Clicking a plan title really selects the node (graph-node clicks are
  // broken — see scene 5) and opens its details, so the quiz tab then
  // shows that node's single question: quiz-mode delta +20, matching the
  // caption, and the results screen shows the mastery change on camera.
  // Fallback (no matching plan session): the diagnostic quiz (+25).
  await scene(SCENES[4], async () => {
    await clickOn(SEL.tabPlan, { after: 1000 });
    await page.waitForSelector('.plan-session', { state: 'visible', timeout: 15000 });
    const picked = await page.evaluate((mcq) => {
      for (const s of document.querySelectorAll('.plan-session')) {
        const m = (s.querySelector('.node-meta')?.textContent || '').match(/node (\S+)/);
        if (m && mcq[m[1]]) {
          const btn = s.querySelector('.plan-title-btn');
          if (!btn) continue;
          const r = btn.getBoundingClientRect();
          return { nodeId: m[1], qid: mcq[m[1]], x: r.x + r.width / 2, y: r.y + r.height / 2, title: btn.textContent };
        }
      }
      return null;
    }, NODE_MCQ);
    let diagnostic = false;
    let nodeId = null;
    let expectedQid = null;
    if (picked) {
      nodeId = picked.nodeId; expectedQid = picked.qid;
      await clickAt(picked.x, picked.y, { travel: 700, after: 1200 });
      const panelText = await page.evaluate(() => document.getElementById('tab-node-panel').textContent);
      if (!panelText.includes('Mastery:')) throw new Error('Plan title click did not open node details');
      console.log('  selected via plan title:', picked.title);
    } else {
      diagnostic = true;
      console.log('  no planned node with an MCQ — falling back to diagnostic quiz');
    }
    // Mastery before, read from the DOM (node details panel).
    const readPanelMastery = () => page.evaluate(() => {
      const m = document.getElementById('tab-node-panel').textContent.match(/Mastery:\s*(\d+)%/);
      return m ? Number(m[1]) : null;
    });
    let masteryBefore = nodeId ? await readPanelMastery() : null;
    await clickOn(SEL.tabQuiz, { after: 1000 });
    if (diagnostic) {
      const startBtn = page.locator(SEL.quizPanel + ' button', { hasText: 'Start diagnostic quiz' });
      if (await startBtn.count()) await clickOn(startBtn, { after: 1000 });
    }
    await page.waitForSelector('.quiz-question', { state: 'visible', timeout: 15000 });
    const qid = await page.evaluate(() => document.querySelector('.quiz-question')?.dataset.qid);
    const spec = ANSWERS[qid];
    if (!spec) throw new Error('Unknown question id on screen: ' + qid);
    if (expectedQid && qid !== expectedQid) throw new Error(`Expected question ${expectedQid} for node ${nodeId}, got ${qid}`);
    const qNodeId = nodeId || await page.evaluate((qid) => {
      const q = (JSON.parse(localStorage.getItem('graphtutor-state-v1') || '{}').quiz?.questions || []).find((x) => x.id === qid);
      return q?.nodeId || null;
    }, qid);
    if (masteryBefore === null && qNodeId) masteryBefore = await masteryOf(qNodeId);
    console.log(`  question ${qid} (node ${qNodeId}, ${diagnostic ? 'diagnostic' : 'single-node quiz'}), mastery before: ${masteryBefore}`);
    if (spec.kind === 'mcq') {
      await clickOn(page.locator('.quiz-question .choice-btn').nth(spec.answer), { after: 1500 });
    } else {
      await page.locator('.quiz-question .short-answer-input').fill(spec.answer);
      await sleep(600);
      await clickOn(page.locator('.quiz-question button', { hasText: 'Check' }), { after: 1500 });
    }
    const feedback = await page.evaluate(() => document.querySelector('.quiz-question .quiz-feedback')?.textContent || '');
    let masteryAfter = qNodeId ? await readPanelMastery() : null;
    if (masteryAfter === null && qNodeId) masteryAfter = await masteryOf(qNodeId);
    const expectedDelta = diagnostic ? 25 : 20;
    const ok = feedback.startsWith('Correct!') && masteryBefore !== null && masteryAfter === masteryBefore + expectedDelta;
    verification.quiz = { qid, nodeId: qNodeId, diagnostic, via: diagnostic ? 'diagnostic' : 'plan-title', feedback, masteryBefore, masteryAfter, expectedDelta, verified: ok };
    console.log('  quiz:', JSON.stringify(verification.quiz));
    if (!feedback.startsWith('Correct!')) throw new Error('Answer was not marked correct: ' + feedback);
    if (!ok) problems.push(`scene 6: mastery did not move by +${expectedDelta} (${masteryBefore} -> ${masteryAfter})`);
    // Show the results screen with the mastery change (visible DOM proof).
    const resultsBtn = page.locator('.quiz-question button', { hasText: 'See results' });
    if (await resultsBtn.count()) { await clickOn(resultsBtn, { after: 1200 }); }
    const endScreen = await page.evaluate((sel) => document.querySelector(sel).innerText.replace(/\n+/g, ' | ').slice(0, 300), SEL.quizPanel);
    verification.quiz.endScreen = endScreen;
    console.log('  end screen:', endScreen);
    await sleep(500);
  });

  // ---- Scene 7 (100–120s): study plan, then export JSON (download proof). ----
  await scene(SCENES[5], async () => {
    await clickOn(SEL.tabPlan, { after: 1200 });
    await page.waitForSelector('.plan-session', { state: 'visible', timeout: 15000 });
    const header = await page.evaluate(() => document.querySelector('.plan-header')?.textContent || '');
    const sessionCount = await page.evaluate(() => document.querySelectorAll('.plan-session').length);
    console.log('  plan:', header, '| sessions on screen:', sessionCount);
    if (sessionCount !== 8) problems.push(`scene 7: expected 8 plan sessions, found ${sessionCount}`);
    const panelBox = await page.locator(SEL.planPanel).boundingBox();
    await glide(panelBox.x + panelBox.width / 2, panelBox.y + panelBox.height / 2, 800);
    for (let i = 0; i < 3; i++) { await page.mouse.wheel(0, 400); await sleep(900); }
    await page.evaluate(() => { document.getElementById('tab-plan-panel').scrollTop = 0; });
    await sleep(800);
    const [download] = await Promise.all([
      page.waitForEvent('download', { timeout: 15000 }),
      clickOn(SEL.btnExport, { after: 1500 }),
    ]);
    const dest = path.join(WORK, download.suggestedFilename() || 'graphtutor-export.json');
    await download.saveAs(dest);
    const parsed = JSON.parse(fs.readFileSync(dest, 'utf8'));
    verification.export = { file: path.basename(dest), nodes: parsed.graph?.nodes?.length ?? null, sessions: parsed.plan?.sessions?.length ?? null };
    console.log('  export:', JSON.stringify(verification.export));
    if (verification.export.nodes !== 235) problems.push(`scene 7: export has ${verification.export.nodes} nodes, expected 235`);
    await glide(580, 300, 1000); // cursor out of the way for the final frame
  });
} catch (err) {
  exitCode = 1;
  console.error('Recording failed:', err.message);
  problems.push('fatal: ' + err.message);
}

const fps = await page.evaluate(() => window.__demoFrames).catch(() => 0) / Math.max(now(), 1);
const video = page.video();
await context.close();
if (video) { await video.saveAs(OUT_VIDEO); await video.delete(); }
await browser.close();
proxyProc.kill();
await fs.promises.writeFile(path.join(WORK, 'timeline.json'), JSON.stringify(
  { url: URL, fps: +fps.toFixed(1), timeline, verification, problems, notes }, null, 2));

console.log(`\nVideo: ${OUT_VIDEO}`);
console.log(`Recorded ${now().toFixed(1)} s, page frame rate about ${fps.toFixed(1)} fps`);
console.log('Verification:', JSON.stringify(verification, null, 2));
if (problems.length) { exitCode = 1; console.error('Problems during recording:\n  ' + problems.join('\n  ')); }
else console.log('No console errors, page errors or failed requests.');
process.exit(exitCode);
