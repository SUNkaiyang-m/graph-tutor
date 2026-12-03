# GraphTutor — Requirements

## Overview
"GraphTutor" is a browser-based multi-agent knowledge graph tutor. A user
pastes a syllabus (or uploads a `.txt` / `.md` file, or loads the built-in
sample course), and a five-agent pipeline turns it into an interactive
layered knowledge graph, a quiz tied to each concept, and a study plan
ordered by prerequisites and weakest mastery first. The app is a static
site (no backend, no build step) so it can be hosted on GitHub Pages and
recorded for a demo video. The LLM layer is bring-your-own-key (DeepSeek
by default), and a Demo Mode runs the full pipeline on pre-baked outputs
with no key at all, so judges can use the live deployment with zero setup.

## Requirements

### 1. Syllabus input
- **REQ-1.1** The app shall accept syllabus text in three ways: paste
  into a textarea, upload a `.txt` or `.md` file, or load the built-in
  sample course (the real Chinese course 《工业互联网数据采集技术》,
  4 credits / 64 hours, from `data/sample-syllabus.md`).
- **REQ-1.2** The app shall reject empty input (no text and no file) with
  a visible message and shall not start the pipeline.
- **REQ-1.3** Uploaded files larger than 1 MB, or with an extension other
  than `.txt` / `.md`, shall be rejected with a visible message.
- **REQ-1.4** The user shall be able to clear the input and start over
  without reloading the page.
- **Acceptance:** Pasting text, uploading a `.txt` file, and loading the
  sample course each start the pipeline; empty input and an oversized or
  wrong-extension file each show an error and start nothing.

### 2. Five-agent pipeline
- **REQ-2.1** The pipeline shall consist of five agents, each its own
  module with its own system prompt: Orchestrator, Extractor Agent,
  Graph Builder / Validator, Quiz Agent, Planner Agent.
- **REQ-2.2** The Orchestrator shall run the pipeline as a state machine
  (idle → extracting → building → quizzing → planning → done, plus an
  error state), track the current step, and stop the pipeline on an
  unrecoverable agent failure, surfacing the error in the activity log
  and the UI.
- **REQ-2.3** Each agent shall communicate through a strict JSON schema
  (defined in `design.md`); any agent output that fails schema validation
  shall be treated as an agent failure, not silently accepted.
- **REQ-2.4** Each LLM-backed agent call shall retry up to 2 times on
  failure (network error, non-2xx response, invalid JSON, schema
  validation failure) with exponential backoff (1 s, then 2 s), and each
  retry shall be logged.
- **REQ-2.5** Every agent step shall append activity-log entries
  (`{ time, agent, message, status }`, status one of
  `start | done | retry | error`) that are shown live in the UI as the
  pipeline runs.
- **REQ-2.6** The Extractor shall output entities (concepts, skills,
  formulas, examples) and typed relations from the syllabus text; the
  Graph Builder shall dedupe entities, resolve relations, layer the
  graph, and validate it as a DAG before the Quiz Agent runs.
- **Acceptance:** A full run shows a live log with one `start` and one
  `done` entry per agent in order; forcing a bad key produces `error`
  entries and a visible error message, with retries logged first; a
  malformed agent output is rejected and retried, never rendered.

### 3. LLM layer
- **REQ-3.1** The LLM client (`js/llm.js`) shall be OpenAI-compatible:
  POST to `{endpoint}/chat/completions` with `model`, `messages` and
  `response_format: { "type": "json_object" }` (JSON mode), and shall
  parse the JSON from the response choices.
- **REQ-3.2** The default endpoint shall be `https://api.deepseek.com`
  and the default model `deepseek-chat`. The user may change the endpoint
  and model in the settings panel; both are stored in localStorage.
- **REQ-3.3** The API key shall be bring-your-own-key, entered by the user
  in the settings panel, stored ONLY in localStorage, and sent ONLY to the
  configured LLM endpoint as a Bearer token. It shall never be sent to
  any other host, logged to the console, or embedded in any file.
- **REQ-3.4** If no API key is set when a live (non-Demo) run starts, the
  app shall stop before any network call and show a clear message
  telling the user to enter a key or use Demo Mode.
- **REQ-3.5** An invalid key (401) or a network failure shall produce a
  clear, non-technical error message in the log and the UI, and shall
  offer two actions: Retry, and Run Demo Mode instead.
- **REQ-3.6** Demo Mode shall bypass the LLM entirely: the Orchestrator
  shall load the pre-baked outputs in `data/demo-graph.json`,
  `data/demo-quiz.json` and `data/demo-plan.json`, run the same pipeline
  steps and log entries, and produce the same graph, quiz and plan views
  as a live run — with no API key and no network calls to any LLM.
- **Acceptance:** With a valid key, a live run produces a graph; with no
  key, the run is refused before any network call; with a bad key, the
  error message names the problem and offers Retry and Demo Mode; in
  Demo Mode the full pipeline completes with zero LLM calls and zero
  console errors.

### 4. Knowledge graph
- **REQ-4.1** The graph shall be rendered as a hand-rolled SVG (no graph
  library) in a layered layout: layer 1 = course, 2 = module, 3 = unit,
  4 = concept, 5 = sub-concept, 6 = ability. Nodes in the same layer
  shall be laid out in a row; edges shall connect parent to child
  (`contains`) and concept to concept (`prerequisite`,
  `requires-skill`).
- **REQ-4.2** The Graph Builder shall validate the graph as a DAG before
  it is rendered: no cycles, and every node reachable from the course
  root. Validation failure shall be an agent error (REQ-2.4 retry path),
  not a rendered broken graph.
- **REQ-4.3** The Graph Builder shall dedupe entities (same label and
  type, ignoring case and surrounding whitespace, collapse to one node)
  and drop relations that point at missing nodes.
- **REQ-4.4** Clicking a node shall open a detail panel showing the node
  label, layer, type, parent, details list, mastery, and the quiz
  questions tied to that node.
- **REQ-4.5** The graph canvas shall support pan (drag background) and
  zoom (mouse wheel and +/- buttons), and shall fit the whole graph in
  view on first render.
- **REQ-4.6** Nodes shall be color-coded by mastery: not started (grey),
  weak (red/amber), in progress (amber/yellow), mastered (green). A
  legend shall explain the colors.
- **Acceptance:** The sample course renders with all six layers, correct
  parent-child grouping, no cycles and every node reachable (verified by
  the validator); clicking a concept shows its details and its quiz;
  pan/zoom work; mastery colors update after quiz answers.

### 5. Quiz
- **REQ-5.1** The Quiz Agent shall generate questions per concept: at
  least one multiple-choice question and at least one short-answer
  question for each concept node, with the answer tied to the source
  concept (`nodeId`).
- **REQ-5.2** Quiz mode shall present one question at a time, show the
  linked concept, and give immediate feedback (correct / incorrect with
  the explanation) after each answer.
- **REQ-5.3** Answering a question shall update the mastery of its
  `nodeId` (correct raises it, incorrect lowers or leaves it unchanged,
  clamped to 0–100), and the graph node color shall update immediately.
- **REQ-5.4** Quiz progress (answered questions and per-node mastery)
  shall be persisted in localStorage and restored on reload.
- **REQ-5.5** The user shall be able to take a diagnostic quiz (a short
  mixed set across concepts) and to quiz a single node from its detail
  panel.
- **Acceptance:** Every concept has at least one MCQ and one short-answer
  question; answering updates the linked node's mastery and color;
  reloading the page keeps the mastery; a diagnostic run covers more
  than one concept.

### 6. Study plan
- **REQ-6.1** The Planner Agent shall run after a diagnostic quiz and
  score mastery per node from the diagnostic answers.
- **REQ-6.2** The study plan shall be ordered by prerequisites first
  (a node appears before any node that depends on it) and, among nodes
  at the same prerequisite depth, weakest mastery first.
- **REQ-6.3** Each plan session shall name a node, a duration in minutes,
  a reason (naming the prerequisite it unlocks and the current mastery),
  and concrete tasks to do.
- **REQ-6.4** The plan view shall show the ordered sessions, total
  minutes, and a summary; a session shall link back to its node in the
  graph and to its quiz questions.
- **REQ-6.5** Regenerating the plan after further quiz answers shall
  produce an updated plan reflecting the new mastery values.
- **Acceptance:** The plan's order never places a node after a node that
  requires it as a prerequisite; the weakest-mastery nodes appear
  earliest within each prerequisite tier; total minutes are the sum of
  session minutes; re-running after new answers changes the order.

### 7. Persistence & portability
- **REQ-7.1** The app shall auto-save the graph, quiz progress, mastery
  and plan to localStorage after every change, and restore them on load.
- **REQ-7.2** Export shall download one JSON file containing the graph,
  quiz, plan and mastery state (versioned, `version: 1`).
- **REQ-7.3** Import shall load an exported JSON file, validate it fully
  (version, graph DAG rules per REQ-4.2, question `nodeId`s exist in the
  graph, plan `nodeId`s exist in the graph), and only then replace the
  current state.
- **REQ-7.4** An invalid import file shall be rejected with a visible
  message and the current state shall be left unchanged.
- **Acceptance:** Export → clear state → import returns an identical
  graph, quiz, plan and mastery; importing a corrupt or wrong-schema
  file shows an error and changes nothing.

### 8. UI & language
- **REQ-8.1** The UI shall have a top bar (title, Demo Mode toggle, API
  key settings, export/import), an input panel (paste / upload / sample
  course, Run button), a graph canvas, a live activity log, and
  detail / quiz / plan panels.
- **REQ-8.2** All UI chrome (labels, buttons, messages, log text) shall
  be in English. Course content (syllabus text, node labels, questions,
  plan text) stays in the source language (Chinese for the sample
  course).
- **REQ-8.3** The layout shall be usable at 1280x800: input panel and
  graph visible without horizontal scrolling, log readable, panels not
  overlapping.
- **REQ-8.4** Every visible button and control shall work; there shall be
  no placeholder text, dead controls or "coming soon".
- **Acceptance:** Layout is usable at 1280x800; every button does what
  its label says; the sample course renders with English chrome around
  Chinese content; no placeholder text or dead controls.

### 9. Technical constraints
- **REQ-9.1** The app shall be plain static files (`index.html`, `css/`,
  `js/` ES modules, `data/` JSON/Markdown) with no npm build step and
  no backend or server-side code.
- **REQ-9.2** No code shall be copied from any other project (including
  the author's earlier Kiroween project); all code in this repo shall be
  written during the Dec 1–7, 2026 sprint.
- **REQ-9.3** The page shall load with zero console errors and zero
  failed network requests on a normal connection, in both live and Demo
  modes.
- **REQ-9.4** The app shall run from `python3 -m http.server` and from
  GitHub Pages with no configuration changes.
- **REQ-9.5** The repo shall contain this `.kiro` spec directory and a
  README that explains the project, how to run it, and how Demo Mode
  works.
- **Acceptance:** `python3 -m http.server` serves the app; it runs in
  Chrome with no console errors; all files are committed to a public
  GitHub repo with `/.kiro` at the root and GitHub Pages enabled.

## Acceptance Checklist
Kiro must verify every item below before declaring the work done. A
failed item blocks the declaration; fix it and re-run the check.
1. Demo Mode runs the full pipeline end-to-end with no API key.
2. Graph renders with correct layering, no cycles, all nodes reachable.
3. Quiz answering updates per-node mastery and persists across reload.
4. Study plan respects prerequisites and lists weakest mastery first.
5. Export → clear → import round-trips identically.
6. Invalid import rejected with message, state unchanged.
7. Page loads with zero console errors from a plain static host.
8. LLM failure (bad key / network) shows a clear error and offers retry
   or Demo Mode.
