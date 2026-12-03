# GraphTutor — Devpost Submission Draft

> Draft for the Zyrelyx Global AI Hackathon (Devpost). Copy each section into the matching Devpost form field. Do not edit after the Dec 7, 2026, 13:00 CST deadline.

## Title

GraphTutor

## Tagline

Five AI agents turn any syllabus into a knowledge graph, a quiz, and a study plan.

## Inspiration

The builder is studying how AI agents work — Agent = LLM + context + tools — and wanted to build a real multi-agent system rather than a single prompt. He had previously built a knowledge graph for a teacher, and saw that a graph alone does not teach: it needs questions to test understanding and a plan for what to study next. GraphTutor closes that loop, and it is grounded in a real course: the built-in sample is his actual course, 《工业互联网数据采集技术》 (Industrial Internet Data Collection Technology).

## What it does

Paste a syllabus (or load the sample course) and five agents turn it into a layered knowledge graph, a quiz, and a prerequisite-ordered study plan. The Extractor pulls concepts and typed relations from the syllabus; the Graph Builder assembles and validates a DAG; the Quiz Agent writes questions tied to specific graph nodes; the Planner runs a diagnostic and orders study sessions by prerequisites, weakest mastery first. On the sample course the pipeline produces a graph of 235 nodes and 287 edges, a 20-question quiz, and an 8-session study plan. Answering a quiz question moves that node's mastery (+20 for correct, −10 for incorrect); a diagnostic does the same at +25/−10. Demo Mode runs the full pipeline with no API key, using pre-baked outputs; Live Mode runs the same pipeline against a real LLM with the user's own key.

## How we built it

GraphTutor is a static site: vanilla JavaScript ES modules, hand-rolled SVG for the graph, no backend, and no build step — it runs from any static host, including GitHub Pages. Each of the five agents is its own module with its own system prompt and a strict JSON in/out schema: the Orchestrator (a state machine that routes the pipeline, tracks state, and retries on failure), the Extractor, the Graph Builder/Validator (dedupe, layering, cycle detection, and reachability checks so the graph is a valid DAG), the Quiz Agent, and the Planner. Below them sits a single OpenAI-compatible LLM layer (JSON mode, retry), defaulting to DeepSeek (`deepseek-chat`); any OpenAI-compatible endpoint works, and the key is stored only in the browser's localStorage. Demo Mode loads pre-baked outputs from `data/demo-*.json` so the whole pipeline runs with no key and no LLM calls. Development was spec-driven in Kiro IDE, with the requirements, design, and tasks in `.kiro/specs/graph-tutor/`.

## Challenges we ran into

The hardest part was keeping five agents' JSON outputs strictly typed — a loose schema in one agent broke the next one, so every agent boundary got validation and retry handling. Validating the graph as a DAG was the second challenge: cycle detection and reachability checks had to hold for every node, not just the happy path. The third was making Demo Mode work with zero setup (pre-baked outputs, no key) while keeping Live Mode fully functional on the same pipeline, so the demo is never a separate, simpler app.

## Accomplishments that we're proud of

This is a real multi-agent orchestration, not a single prompt: five agents with strict contracts pass structured data between each other, every step is inspectable live in the activity log, and the Planner's study plan is genuinely computed from diagnostic mastery plus prerequisite order — not templated text. The sample pipeline produces a 235-node, 287-edge graph, 20 questions, and an 8-session plan, and all 8/8 acceptance items passed (pipeline end-to-end, DAG validation, mastery updates, prerequisite-ordered plan, export/import round-trip, and zero console errors).

## What we learned

Agent = LLM + context + tools only works if the contracts between agents are strict. JSON schemas and validation between agents mattered more than any single prompt: once each agent's input and output were precisely defined, the pipeline became debuggable, retryable, and trustworthy — and the Orchestrator could treat each agent as a reliable step instead of a black box.

## What's next

More input types (PDF syllabus, course video transcripts), spaced-repetition scheduling in the Planner, and a teacher mode with a class-wide mastery dashboard.

## Built with

JavaScript, HTML, CSS, SVG, DeepSeek API, OpenAI-compatible API, GitHub Pages, Kiro

## Links

- Live demo: https://sunkaiyang-m.github.io/graph-tutor/
- Source code: https://github.com/SUNkaiyang-m/graph-tutor
- Demo video: VIDEO_URL_TBD — upload the finished video to YouTube and paste the link here

## Sprint-window disclosure

Core application code, prompts and agent logic were written Dec 1–7, 2026.

## Honesty note

Demo Mode runs the full pipeline with no key. Live Mode takes the user's own DeepSeek-compatible key and was not end-to-end tested with a real key.
