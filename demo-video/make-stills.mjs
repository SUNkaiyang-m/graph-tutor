// Renders the two still images for the GraphTutor demo video:
//   out/architecture.png — ASCII architecture diagram from README.md
//   out/endcard.png      — title + links + Demo/Live mode line
// Screenshots are 1280x720, rendered from local HTML (no network needed,
// but the meta-chromium build still requires the WebGL policy flags).
//
//   node demo-video/make-stills.mjs

import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const WORK = path.join(HERE, 'out');
const VIEW = { width: 1280, height: 720 };

const DIAGRAM = [
  '                         ┌─────────────────────┐',
  '                         │   Orchestrator      │  routes the pipeline,',
  '                         │  (state machine)    │  tracks state, retries',
  '                         └──────┬──────────────┘  on failure',
  '                                │',
  '        ┌───────────┬───────────┼───────────┬───────────┐',
  '        ▼           ▼           ▼           ▼           ▼',
  '   Extractor   Graph Builder  Quiz Agent  Planner    (each agent =',
  '   syllabus →   dedupe +      questions    diagnostic',
  '   entities +   layer +       per concept  quiz → mastery',
  '   relations    validate DAG  + answers    → study plan)',
  '        │           │           │           │',
  '        └───────────┴───────────┴───────────┘',
  '                                │',
  '                    ┌───────────┴───────────┐',
  '                    │  LLM layer (OpenAI-   │',
  '                    │  compatible, JSON     │',
  '                    │  mode, retry)         │',
  '                    └───────────┬───────────┘',
  '                                │',
  '                    UI: SVG graph · activity log',
  '                        quiz · study plan · export',
].join('\n');

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');

const pageCss = `
  * { margin: 0; padding: 0; box-sizing: border-box; }
  body { width: 1280px; height: 720px; background: #0b1220; color: #e2e8f0;
    font-family: "Segoe UI", system-ui, "Noto Sans CJK SC", sans-serif;
    display: flex; flex-direction: column; align-items: center; justify-content: center; }
  h1 { font-size: 38px; font-weight: 700; color: #ffffff; margin-bottom: 10px; letter-spacing: .5px; }
  h1 .logo { color: #4f8cff; }
  .sub { font-size: 19px; color: #94a3b8; margin-bottom: 26px; }
  pre { font-family: "DejaVu Sans Mono", "Noto Sans Mono CJK SC", monospace; font-size: 17px;
    line-height: 1.5; color: #cbd5e1; background: #111c33; border: 1px solid #263554;
    border-radius: 12px; padding: 22px 30px; }
  .links { font-family: "DejaVu Sans Mono", "Noto Sans Mono CJK SC", monospace; font-size: 27px;
    color: #7db4ff; line-height: 1.9; text-align: center; }
  .note { font-size: 23px; color: #cbd5e1; margin-top: 34px; }
  .note b { color: #ffffff; }
`;

const archHtml = `<!DOCTYPE html><html><head><meta charset="utf-8"><style>${pageCss}</style></head><body>
  <h1><span class="logo">⬡</span> GraphTutor — Architecture</h1>
  <p class="sub">One orchestrator · four worker agents · one LLM layer</p>
  <pre>${esc(DIAGRAM)}</pre>
</body></html>`;

const endHtml = `<!DOCTYPE html><html><head><meta charset="utf-8"><style>${pageCss}</style></head><body>
  <h1 style="font-size:76px"><span class="logo">⬡</span> GraphTutor</h1>
  <p class="sub" style="font-size:24px;margin-bottom:44px">Multi-Agent Knowledge Graph Tutor</p>
  <p class="links">github.com/SUNkaiyang-m/graph-tutor<br>sunkaiyang-m.github.io/graph-tutor</p>
  <p class="note"><b>Demo Mode</b> needs no key &nbsp;·&nbsp; <b>Live Mode</b> uses your own DeepSeek-compatible key</p>
</body></html>`;

await fs.promises.mkdir(WORK, { recursive: true });
const policyFile = path.join(HERE, 'webgl-policy.txt');
const policySha = crypto.createHash('sha256').update(fs.readFileSync(policyFile)).digest('hex');
const browser = await chromium.launch({
  executablePath: '/opt/meta-chromium/chrome',
  headless: true,
  args: ['--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage',
    `--hatch-webgl-allowed-domains-file=${policyFile}`, `--hatch-webgl-allowed-domains-sha256=${policySha}`],
});
const ctx = await browser.newContext({ viewport: VIEW, deviceScaleFactor: 1 });
const page = await ctx.newPage();
await page.setContent(archHtml);
await page.waitForTimeout(400);
await page.screenshot({ path: path.join(WORK, 'architecture.png') });
await page.setContent(endHtml);
await page.waitForTimeout(400);
await page.screenshot({ path: path.join(WORK, 'endcard.png') });
await browser.close();
console.log('Wrote out/architecture.png and out/endcard.png');
