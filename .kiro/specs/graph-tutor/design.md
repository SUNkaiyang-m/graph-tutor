# GraphTutor — Design

## Architecture
Static single-page app. No framework, no bundler, no backend. The LLM is
called directly from the browser (bring-your-own-key); Demo Mode replaces
the LLM with pre-baked JSON files so the app works with zero setup.

```
index.html                  # layout shell (top bar, input panel, graph canvas,
                            #   activity log, detail/quiz/plan panels)
css/styles.css              # light theme, responsive flex layout, mastery colors
js/main.js                  # app bootstrap, UI wiring, panel switching, state glue
js/llm.js                   # OpenAI-compatible client (JSON mode, errors, timeout)
js/agents/orchestrator.js   # pipeline state machine, retries, activity log
js/agents/extractor.js      # syllabus text -> entities + typed relations
js/agents/graphBuilder.js   # dedupe, layering, DAG validation
js/agents/quizAgent.js      # per-concept MCQ + short-answer generation
js/agents/planner.js        # diagnostic scoring + ordered study plan
js/graph.js                 # hand-rolled SVG layered layout, pan/zoom, node click
js/quiz.js                  # quiz UI, answer checking, mastery updates
js/plan.js                  # study plan rendering
js/store.js                 # localStorage persistence, export/import, validation
js/demo.js                  # Demo Mode: loads data/demo-*.json, no LLM calls
data/sample-syllabus.md     # built-in sample course (Chinese syllabus text)
data/demo-graph.json        # pre-baked graph for Demo Mode
data/demo-quiz.json         # pre-baked quiz for Demo Mode
data/demo-plan.json         # pre-baked study plan for Demo Mode
```

## Modules

### main.js
- **Bootstrap:** loads saved state from `store.js` on start; if a saved
  graph exists, renders it immediately; otherwise shows the input panel
  with the sample course offered.
- **UI wiring:** Run button starts the pipeline (live or Demo, per the
  Demo Mode toggle); settings panel edits endpoint, model and API key;
  export / import buttons call `store.js`; node clicks in `graph.js`
  open the detail panel.
- **State:** single `state` object (`graph`, `quiz`, `plan`, `mastery`,
  `log`, `mode`). Every mutation calls `store.save()` (auto-save).

### llm.js
- **Client:** `async function chatJSON({ endpoint, model, apiKey, systemPrompt, userContent })`.
  POSTs to `${endpoint}/chat/completions` with
  `{ model, messages: [{role:"system",...},{role:"user",...}], response_format: { type: "json_object" }, temperature: 0.2 }`,
  `Authorization: Bearer <apiKey>`, `Content-Type: application/json`.
  30 s timeout via `AbortController`.
- **Parsing:** reads `choices[0].message.content`, `JSON.parse`s it, and
  throws a typed error (`LlmError`) on: non-2xx status (with the status
  code attached, so 401 can be told apart), network/timeout failure, or
  unparseable JSON.
- **Key rule:** the key is read from localStorage at call time and is
  passed only to the configured endpoint. `llm.js` never logs the key,
  never stores it anywhere else, and never sends it to any other host.
- **Defaults:** endpoint `https://api.deepseek.com`, model
  `deepseek-chat`. Both overridable in settings and persisted in
  localStorage under `graphTutor.settings`.

### agents/orchestrator.js
- **State machine:** `idle → extracting → building → quizzing →
  planning → done`, plus `error`. Only the Orchestrator moves the state;
  each agent function returns its parsed JSON or throws.
- **Run sequence (live mode):** extractor (syllabus text) → graphBuilder
  (extractor output) → quizAgent (validated graph) → planner (graph +
  diagnostic answers). Each step logs `start` before the call and
  `done` after it validates.
- **Retry:** on any agent failure (LLM error, JSON parse error, schema
  validation failure) the step retries up to 2 more times with
  exponential backoff (wait 1 s, then 2 s), logging `retry` each time.
  After the third failure the state becomes `error`, the log gets an
  `error` entry, and the UI shows the error with Retry and Run Demo Mode
  buttons.
- **Demo Mode:** the same state machine and the same log entries, but
  each step loads its pre-baked file from `data/demo-*.json` (via
  `demo.js`) instead of calling the LLM. The `graphBuilder` step still
  runs real DAG validation over the demo graph.
- **Activity log:** `log(agent, message, status)` appends
  `{ time: new Date().toISOString(), agent, message, status }` to
  `state.log` and re-renders the log panel live. Agent names are exactly
  `orchestrator | extractor | graphBuilder | quizAgent | planner`.

### agents/extractor.js
- **System prompt (core):** "You extract a knowledge graph draft from a
  course syllabus. Output ONLY strict JSON matching the given schema.
  Identify concepts, skills, formulas and examples as entities; give
  each a short id, a label in the syllabus language, a type, and a
  `parent` hint (module/unit it belongs to). Emit typed relations:
  `contains` (parent→child), `prerequisite` (must-learn-first),
  `requires-skill` (concept needs a skill). Do not invent content not
  in the syllabus. Do not add prose outside the JSON."
- **Input:** raw syllabus text (truncated to ~12,000 characters if
  longer, with a log note). **Output:** `{ entities: [...], relations:
  [...] }`, where an entity is `{ id, label, type, parent, details: []
  }` and a relation is `{ from, to, type }`.
- **Validation:** every entity has a non-empty `id` and `label` and a
  `type` in `concept | skill | formula | example`; every relation
  references existing entity ids and a known type; ids are unique.
  Validation failure throws so the Orchestrator retries.

### agents/graphBuilder.js
- **Dedupe:** entities with the same label and type (case-insensitive,
  trimmed) collapse to one node; the first id wins, and all relations
  are rewritten to the surviving id. Relations pointing at missing
  nodes are dropped (logged).
- **Layering:** nodes are assigned layers 1–6 by type and structure:
  1 = course (single root node built from the course title),
  2 = module, 3 = unit, 4 = concept, 5 = sub-concept, 6 = ability.
  A node's `parent` is its containing module/unit/concept; `contains`
  edges are derived from the parent chain. Sub-concepts (layer 5) are
  entities whose parent is a concept; abilities (layer 6) are `skill`
  entities linked by `requires-skill`.
- **DAG validation:** (a) cycle check — depth-first search over
  `prerequisite` + `contains` edges; any back-edge is a cycle and
  fails validation. (b) Reachability — breadth-first search from the
  course root over all edges; every node must be reached. A node that
  fails reachability is attached under its nearest module/unit parent
  if one exists, otherwise validation fails.
- **Output:** the Graph JSON (see Data model). The builder never calls
  the LLM; it is pure deterministic code, so its failures are schema /
  validation failures, not network failures.
- **Sample course shape:** 1 course node, 5 modules, 14 units, 44
  concepts, 127 sub-concepts, 44 abilities (matches
  `data/sample-syllabus.md`).

### agents/quizAgent.js
- **System prompt (core):** "You write quiz questions for one concept
  at a time. Output ONLY strict JSON matching the given schema. Each
  question must test the named concept only, must be answerable from
  the concept details, and must carry the concept's `nodeId`. Write
  exactly one multiple-choice question (4 choices, one correct) and
  one short-answer question per concept. Every question needs a short
  explanation of the correct answer."
- **Input:** validated graph (nodes + details). **Output:** the Quiz JSON
  (see Data model), at least one `mcq` and one `short` question per
  concept node. Questions are generated concept-by-concept in batches
  (one LLM call per batch of up to 8 concepts) to keep responses small
  and failures local.
- **Validation:** every question has a unique `id`, a `nodeId` that
  exists in the graph, a `kind` of `mcq | short`, a non-empty `question`
  and `explanation`; MCQ questions have exactly 4 choices and an
  `answer` index 0–3; short-answer questions have a non-empty string
  `answer`.

### agents/planner.js
- **Input:** the graph, the diagnostic quiz answers, and per-node
  mastery. **Diagnostic scoring:** each diagnostic answer contributes
  to its question's `nodeId` mastery (correct = +25, incorrect = −10,
  clamped 0–100); unanswered/unattempted nodes keep mastery 0.
- **Ordering:** topological sort by `prerequisite` edges (a node comes
  before any node that lists it as a prerequisite), then within the
  same prerequisite depth, weakest mastery first (ascending mastery,
  ties broken by layer, then by label). The sort is deterministic.
- **Sessions:** one session per concept/sub-concept node with mastery
  below 80, in the sorted order. Each session has `order`, `nodeId`,
  `title` (node label), `minutes` (30 for a sub-concept, 45 for a
  concept, scaled +15 if mastery < 30), a `reason` naming the
  prerequisite it unlocks and the current mastery percentage, and 2–4
  concrete `tasks` (review the concept details, do its quiz questions,
  work an example).
- **Output:** the Plan JSON (see Data model) with `generatedFrom:
  "diagnostic"` and a one-paragraph `summary` stating total sessions,
  total minutes, and the weakest area. The planner may call the LLM
  once to word the summary and tasks, but the ordering and minutes are
  computed deterministically in code — the LLM never decides the order.
  In Demo Mode the pre-baked plan is loaded and only the mastery
  numbers are re-checked against the current state.

### graph.js
- **Rendering:** hand-rolled SVG, no graph library. One `<g>` per
  layer (layer 1 at top, layer 6 at bottom), nodes as rounded
  rectangles with the label inside, edges as straight or gently curved
  lines. Layout is column-based: each layer is a horizontal row;
  node x positions are assigned left-to-right in the order nodes appear
  in `graph.nodes`; the SVG `viewBox` grows to fit the widest layer.
  Labels longer than 12 characters are truncated with an ellipsis in
  the box (full label in the detail panel and in a `<title>` tooltip).
- **Interaction:** click a node → `main.js` opens the detail panel for
  that node (label, layer, type, parent, details, mastery, its quiz
  questions). Drag the background → pan (translate the root `<g>`).
  Mouse wheel and +/- buttons → zoom (scale 0.3–3, centered on the
  pointer / canvas center). "Fit" button resets pan/zoom to show the
  whole graph.
- **Mastery colors:** node fill by mastery — 0 / not started: grey
  `#9aa0a6`; 1–39: red `#d93025`; 40–69: amber `#f9ab00`; 70–99: light
  green `#81c995`; 100: green `#188038`. A legend under the canvas
  explains the colors. Selected node gets a blue outline.

### quiz.js
- **Modes:** single-node quiz (from a node's detail panel) and
  diagnostic quiz (one question per concept, up to 12, spread across
  modules, picked deterministically by node order).
- **Flow:** one question at a time; shows the question, the linked
  concept label, and (for MCQ) 4 choice buttons; short answers use a
  text input with a "Check" button (case-insensitive, trimmed compare;
  a correct short answer also accepts the answer string as a substring
  match). After answering, shows correct/incorrect plus the
  explanation, then a Next button.
- **Mastery update:** correct MCQ/short answer: mastery +20 for that
  `nodeId`; incorrect: −10; clamped 0–100. The graph re-colors the node
  immediately and `store.save()` persists the change.
- **End screen:** score (correct / total), per-node mastery changes,
  and a "Generate study plan" button (runs the Planner Agent).

### plan.js
- **Rendering:** ordered session list (order number, node title, minutes,
  reason, task checklist), total minutes at the top, and the summary
  paragraph. Each session title is a link: click it to highlight the
  node in the graph; a "Quiz this node" button next to each session
  opens its quiz.
- **Regeneration:** the "Regenerate plan" button re-runs the Planner
  Agent with the current mastery and replaces the plan (old plan kept
  until the new one validates).

### store.js
- **Keys:** all under localStorage prefix `graphTutor.` — `state`
  (graph, quiz, plan, mastery, log, mode), `settings` (endpoint,
  model, apiKey), `demo` flag.
- **Save / load:** `save()` writes the whole state as one JSON string
  after every mutation; `load()` parses it on startup and returns
  `null` on missing or corrupt data (corrupt saved state is ignored,
  never crashes the page).
- **Export:** downloads a single JSON file
  `graphtutor-export.json` with `{ version: 1, graph, quiz, plan,
  mastery, exportedAt }`.
- **Import:** `validateImport(obj)` checks, in order: object with
  `version === 1`; `graph` passes the same DAG validation as
  `graphBuilder.js` (no cycles, all nodes reachable); every quiz
  question's `nodeId` exists in the graph; every plan session's
  `nodeId` exists in the graph; mastery keys all exist in the graph.
  The current state is only replaced after all checks pass; on any
  failure the file is rejected with a visible message and the state is
  untouched.

### demo.js
- **Role:** the only module that knows about the demo files. Exports
  `loadDemoGraph()`, `loadDemoQuiz()`, `loadDemoPlan()`, each fetching
  its `data/demo-*.json` and parsing it. No LLM calls, no key needed.
- **Behavior:** the Orchestrator calls these in Demo Mode at the same
  pipeline steps a live run would use, with the same log entries, so
  the UI behaves identically. The demo data describes the same sample
  course (《工业互联网数据采集技术》) so the graph, quiz and plan are
  mutually consistent.

## Data model
Graph JSON (v1), used for localStorage, export/import and Demo Mode:
```json
{
  "version": 1,
  "course": {
    "id": "course",
    "title": "工业互联网数据采集技术",
    "credits": 4,
    "hours": 64
  },
  "nodes": [
    {
      "id": "c1",
      "label": "数据采集概述",
      "layer": 4,
      "type": "concept",
      "parent": "u1",
      "mastery": 0,
      "details": ["数据采集是工业互联网的第一步。"]
    }
  ],
  "edges": [
    { "from": "u1", "to": "c1", "type": "contains" }
  ]
}
```
Layers: 1 = course, 2 = module, 3 = unit, 4 = concept, 5 = sub-concept,
6 = ability. Node types: `course | module | unit | concept | subconcept |
ability`. Edge types: `contains | prerequisite | requires-skill`.
Mastery is an integer 0–100, stored on the node (and mirrored in
`state.mastery`).

Quiz JSON (v1):
```json
{
  "version": 1,
  "questions": [
    {
      "id": "q1",
      "nodeId": "c1",
      "kind": "mcq",
      "question": "数据采集的首要任务是什么？",
      "choices": ["传输数据", "获取现场数据", "存储数据", "展示数据"],
      "answer": 1,
      "explanation": "采集的首要任务是从现场设备获取原始数据。"
    },
    {
      "id": "q2",
      "nodeId": "c1",
      "kind": "short",
      "question": "请简述数据采集在工业互联网中的作用。",
      "answer": "获取现场数据，为上层应用提供数据基础。",
      "explanation": "没有采集就没有后续的传输、存储与分析。"
    }
  ]
}
```
`kind` is `mcq | short`. For `mcq`, `answer` is the index (0–3) of the
correct choice; for `short`, `answer` is the expected string.

Plan JSON (v1):
```json
{
  "version": 1,
  "generatedFrom": "diagnostic",
  "sessions": [
    {
      "order": 1,
      "nodeId": "c3",
      "title": "传感器接口",
      "minutes": 45,
      "reason": "prerequisite for 工业总线通信；mastery 20%",
      "tasks": ["复习传感器接口类型", "完成本节 2 道测验题", "对照示例接线图练习"]
    }
  ],
  "summary": "共 6 个学习单元，总计 270 分钟。最薄弱的是传感器接口（掌握度 20%），建议先完成该单元再进入工业总线通信。"
}
```
Sessions are ordered by prerequisites, then weakest mastery first.

Activity log entry:
```json
{ "time": "2026-12-03T06:00:00.000Z", "agent": "extractor", "message": "Extracted 42 entities, 58 relations", "status": "done" }
```
`agent` is `orchestrator | extractor | graphBuilder | quizAgent |
planner`; `status` is `start | done | retry | error`.

## UI layout
- **Top bar:** brand "GraphTutor", Demo Mode toggle, Settings (endpoint /
  model / API key), Export JSON / Import JSON, node + question counts.
- **Left panel (input):** textarea for pasting the syllabus, file upload
  (.txt / .md), "Load sample course" button, "Run pipeline" button,
  mode indicator (Live / Demo).
- **Center:** graph canvas (SVG) with pan/zoom/fit controls and the
  mastery legend; below it the live activity log (scrollable, newest
  at the bottom, color-coded by status).
- **Right panel:** tabs for Detail / Quiz / Plan. Detail shows the
  selected node and its quiz questions; Quiz runs one question at a
  time; Plan shows the ordered sessions and total minutes.
- **Footer:** one-line help hint ("Paste a syllabus, or try Demo Mode —
  no API key needed").

## Key decisions
- **Demo Mode is a first-class path, not a fallback:** judges open the
  live deployment and see the whole product working with no key, no
  setup and no network dependency on any LLM. The same pipeline,
  log and views run in both modes; only the data source differs.
- **Key never leaves the browser:** the API key lives only in
  localStorage and is sent only to the user-configured LLM endpoint.
  Nothing else in the app reads it, and no code path sends it anywhere
  else. This is a deliberate privacy property, not an implementation
  detail.
- **Strict JSON everywhere:** every agent's output is validated against
  its schema before the pipeline moves on. A bad output is a retryable
  failure, never data that reaches the graph or the quiz.
- **Deterministic graph and plan logic:** dedupe, layering, DAG
  validation, plan ordering and session minutes are plain code, not LLM
  judgement. The LLM supplies content (entities, questions, wording);
  the code guarantees the structure. That makes the graph and the plan
  testable without any LLM call.
- **Hand-rolled SVG graph:** no graph library, no extra dependency, so
  the layered layout is exactly the one the product needs (course →
  module → unit → concept → sub-concept → ability) and the page stays
  a handful of static files.
- **Import validation first:** an import file is fully validated before
  any state is replaced, so a bad file leaves the current work
  untouched.
- **Auto-save:** every mutation writes localStorage, so a refresh never
  loses a graph, quiz progress or mastery.
- **No copied code:** every file in this repo is written fresh during
  the Dec 1–7 sprint. Nothing is reused from the author's earlier
  projects, including the Kiroween 3D room designer.
