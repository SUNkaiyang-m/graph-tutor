# GraphTutor — Devpost Submission Checklist

Hackathon: **Zyrelyx Global AI Hackathon**
Devpost: https://zyrelyx-global-ai-hackathon.devpost.com/
Deadline: **Dec 7, 2026, 13:00 CST** (Dec 7, 00:00 EST)
Judging: Dec 8–12, 2026 · Winners announced: Dec 13, 2026
Entry: solo, account `ksun3840` (registered ✓)

## Before submitting — verify

- [ ] GitHub repo is **public** and pushed (all code + `data/` + `.kiro/`).
- [ ] GitHub Pages is live and the URL opens the app with no setup.
- [ ] Demo Mode runs the full pipeline end-to-end with **no API key**
      (paste nothing, click "Load sample course" → "Run pipeline").
- [ ] Live LLM mode works with a DeepSeek key (paste key → run → graph
      builds; key stays in localStorage only).
- [ ] Page loads with **zero console errors** (fresh browser, normal network).
- [ ] Graph renders layered correctly, no cycles, all nodes reachable.
- [ ] Quiz answering updates per-node mastery and persists across reload.
- [ ] Study plan respects prerequisites, weakest mastery first.
- [ ] Export → clear → import round-trips identically; invalid file is
      rejected with a message and leaves state unchanged.
- [ ] Video is uploaded to YouTube (public or unlisted) and plays.
- [ ] README states the sprint-window disclosure (core code written
      Dec 1–7, 2026) and credits the sample course standard.

## Devpost form fields

- **Title:** GraphTutor — Multi-Agent Knowledge Graph Tutor
- **Tagline:** Five AI agents turn any syllabus into a knowledge graph,
  a quiz, and a study plan.
- **Links (required):**
  - Live demo (GitHub Pages URL): ___________________________
  - Source code (public GitHub repo): ___________________________
  - Demo video (YouTube URL): ___________________________
- **What it does:** Paste a syllabus → 5-agent pipeline (Orchestrator,
  Extractor, Graph Builder/Validator, Quiz Agent, Planner) builds a layered
  knowledge graph, generates per-concept quiz questions, runs a diagnostic,
  and outputs a prerequisite-ordered study plan. Demo Mode runs everything
  with no API key; bring-your-own-key unlocks live LLM runs (DeepSeek
  default, any OpenAI-compatible endpoint).
- **How we built it:** Static site, vanilla JS ES modules, no backend, no
  build step. Each agent is its own module with its own system prompt and
  strict JSON schema; Orchestrator is a state machine with retry + error
  handling; graph is hand-rolled SVG with layered layout and DAG validation
  (cycle detection + reachability). Spec-driven development in Kiro IDE
  (`.kiro/specs/graph-tutor/`).
- **Challenges we ran into:** Keeping five agents' JSON outputs strictly
  typed; validating the graph as a DAG (no cycles, every node reachable);
  making the demo work with zero setup (pre-baked outputs) while keeping
  live LLM mode fully functional.
- **Accomplishments that we're proud of:** A real multi-agent
  orchestration (not a single prompt): the Planner's study plan is
  genuinely computed from diagnostic mastery + prerequisite order, and the
  whole pipeline is inspectable live in the activity log.
- **What we learned:** Agent = LLM + context + tools only works if the
  contracts between agents are strict — JSON schemas and validation
  between agents matter more than any single prompt.
- **What's next for GraphTutor:** More input types (PDF syllabus, course
  video transcripts), spaced-repetition scheduling in the Planner, and
  teacher mode (class-wide mastery dashboard).
- **Built with:** JavaScript, DeepSeek API, GitHub Pages, Kiro.
- **Try it out (for judges):** Open the live demo → click "Load sample
  course" → "Run pipeline" in Demo Mode (no key needed). To try live LLM
  mode, paste a DeepSeek API key in the API key field.

## Video plan — 2–3 min technical walkthrough

Record a screen capture with voiceover (no face needed). Target ~2:30.

| Time | Shot | What to say / show |
|---|---|---|
| 0:00–0:15 | Hook | "Give GraphTutor a syllabus — five agents turn it into a graph, a quiz, and a study plan." Show the landing page. |
| 0:15–0:45 | Architecture | Show the architecture diagram (README): Orchestrator → 4 agents → LLM layer. Point at the agent modules in the repo. |
| 0:45–1:30 | Live demo, Demo Mode | Load the sample course, run the pipeline, narrate the activity log as each agent finishes; click through graph layers, open a node, answer a quiz question (mastery bar moves). |
| 1:30–2:00 | Live LLM mode | Paste a key (blur it in editing), run on a short pasted syllabus, show the graph building from real LLM output. |
| 2:00–2:20 | Study plan | Show the diagnostic result and the plan: prerequisite order, weakest first, sessions with minutes. |
| 2:20–2:30 | Close | "Static site, no backend, Demo Mode needs no key." Show the GitHub repo + live URL on screen. |

Editing notes: keep the cursor moving, cut dead time between agent steps,
blur the API key frame, export 1280×720, upload as **unlisted** (or public)
to YouTube, title: "GraphTutor — Multi-Agent Knowledge Graph Tutor
(Zyrelyx Hackathon)".

## After submitting

- [ ] Submission status shows SUBMITTED on Devpost (5/5 steps).
- [ ] Links in the submission all open (demo, repo, video).
- [ ] Do not edit the submission after Dec 7, 13:00 CST.
- [ ] Track judging (Dec 8–12) and results (Dec 13).
