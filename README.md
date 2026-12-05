# GraphTutor — Multi-Agent Knowledge Graph Tutor

A browser-based tutor that turns a course syllabus into an interactive
knowledge graph, a quiz, and a personal study plan — built by a pipeline of
five cooperating AI agents. Built for the **Zyrelyx Global AI Hackathon**
(Dec 1–7, 2026 sprint; $15,000, single winner).

Open the page, paste a syllabus (or load the built-in sample course), and
watch the agents work: extract concepts, build and validate the graph, write
quiz questions, diagnose your mastery, and plan what to study next.

## Live demo

- **Deployed app:** https://sunkaiyang-m.github.io/graph-tutor/
- **Demo video:** _(uploading to YouTube — link to be added before Dec 7 submission)_
- **Source code:** https://github.com/SUNkaiyang-m/graph-tutor
- **Devpost submission:** https://zyrelyx-global-ai-hackathon.devpost.com/

**Zero-setup demo:** the app ships with a **Demo Mode** that runs the whole
pipeline on pre-baked outputs — no API key needed. Judges can click through
the full experience in under a minute.

## Architecture

```
                         ┌─────────────────────┐
                         │   Orchestrator      │  routes the pipeline,
                         │  (state machine)    │  tracks state, retries
                         └──────┬──────────────┘  on failure
                                │
        ┌───────────┬───────────┼───────────┬───────────┐
        ▼           ▼           ▼           ▼           ▼
   Extractor   Graph Builder  Quiz Agent  Planner    (each agent =
   syllabus →   dedupe +      questions    diagnostic
   entities +   layer +       per concept  quiz → mastery
   relations    validate DAG  + answers    → study plan)
        │           │           │           │
        └───────────┴───────────┴───────────┘
                                │
                    ┌───────────┴───────────┐
                    │  LLM layer (OpenAI-   │
                    │  compatible, JSON     │
                    │  mode, retry)         │
                    └───────────┬───────────┘
                                │
                    UI: SVG graph · activity log
                        quiz · study plan · export
```

Each agent is its own module (`js/agents/*.js`) with its own system prompt,
a strict JSON in/out schema, input validation, and retry + error handling.
Every agent step writes an entry to the live activity log.

| Agent | Input | Output |
|---|---|---|
| Orchestrator | syllabus text / file | pipeline state, failure handling |
| Extractor | syllabus text | entities (concepts, skills, formulas, examples) + typed relations |
| Graph Builder | extracted entities | layered DAG (module → unit → concept → sub-concept), validated |
| Quiz Agent | validated graph | MCQ + short-answer questions tied to node ids |
| Planner | graph + quiz results | study plan ordered by prerequisites, weakest mastery first |

## How to run locally

No build step, no backend, no install.

```bash
python3 -m http.server 8000
# open http://localhost:8000
```

The page loads with zero console errors. Works from any plain static host.

## How to deploy (GitHub Pages)

1. Push this repo to GitHub (public).
2. Repo → **Settings → Pages** → Source: **Deploy from a branch**,
   branch `main`, folder `/ (root)`.
3. Open `https://<username>.github.io/graph-tutor/` — the app is live.

## API keys (bring your own)

- The LLM layer is OpenAI-compatible. Default endpoint is DeepSeek
  (`https://api.deepseek.com`, model `deepseek-chat`).
- Enter your key in the app's **API key** field. It is stored **only in
  your browser's localStorage** and is sent only to the configured endpoint.
  It is never uploaded anywhere else, and the app has no server.
- No key? Use **Demo Mode**: the full pipeline runs on pre-baked outputs
  (`data/demo-*.json`) with no key and no network calls to any LLM.
- If a call fails (bad key, network, rate limit), the app shows a clear
  error, retries once, and offers to switch to Demo Mode.

## Sample course

The built-in sample course is the real course **《工业互联网数据采集技术》**
(Industrial Internet Data Collection Technology) — 4 credits / 64 hours,
5 modules, 14 units, 44 core concepts, 127 sub-concepts, 44 abilities —
from the course standard 《工业数据采集与边缘服务（中级）课程标准》
("1+X" Industrial Data Collection & Edge Services certification course).
Sample data lives in `data/`; the syllabus text the Extractor reads is
`data/sample-syllabus.md`.

## Project structure

```
index.html                  # layout shell
css/styles.css              # styles (layer color accents)
js/main.js                  # bootstrap, state, UI wiring
js/llm.js                   # OpenAI-compatible client (JSON mode, retry)
js/agents/orchestrator.js   # pipeline state machine
js/agents/extractor.js      # syllabus → entities + relations
js/agents/graphBuilder.js   # dedupe, layer, validate DAG
js/agents/quizAgent.js      # questions per concept
js/agents/planner.js        # diagnostic → mastery → study plan
js/graph.js                 # hand-rolled SVG graph (pan/zoom, click)
js/quiz.js                  # quiz UI + mastery updates
js/plan.js                  # study plan view
js/store.js                 # localStorage, export/import JSON
js/demo.js                  # loads pre-baked demo outputs
data/sample-syllabus.md     # sample course syllabus text
data/demo-graph.json        # pre-baked graph (235 nodes)
data/demo-quiz.json         # pre-baked quiz (20 questions)
data/demo-plan.json         # pre-baked study plan (8 sessions)
.kiro/specs/graph-tutor/    # requirements / design / tasks (Kiro spec)
.kiro/steering/product.md   # product steering
```

## Credits

- No third-party JS libraries: vanilla JS + hand-rolled SVG layout.
- LLM: DeepSeek (`deepseek-chat`) via its OpenAI-compatible API
  (user-supplied key; any OpenAI-compatible endpoint works).
- Sample course content: 《工业数据采集与边缘服务（中级）课程标准》,
  "1+X" Industrial Data Collection & Edge Services certification.
- Built during the Zyrelyx hackathon sprint (Dec 1–7, 2026). All core
  application code, prompts and agent logic in this repo were written
  during the sprint window.
