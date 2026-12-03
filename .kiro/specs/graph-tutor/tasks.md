# GraphTutor — Implementation Tasks

- [x] 1. Scaffold static site: `index.html`, `css/styles.css`, `js/`
      modules (`main.js`, `llm.js`, `store.js`, `demo.js`, `graph.js`,
      `quiz.js`, `plan.js`, `agents/`), `data/` files. No build step,
      no backend.
- [x] 2. State and persistence in `js/store.js`: localStorage save/load
      under the `graphTutor.` prefix, auto-save after every mutation,
      corrupt saved state ignored on load (never crashes the page).
- [x] 3. LLM client in `js/llm.js`: OpenAI-compatible POST to
      `{endpoint}/chat/completions` with JSON mode, 30 s timeout,
      typed errors for 401 / network / bad JSON. Defaults: endpoint
      `https://api.deepseek.com`, model `deepseek-chat`.
- [x] 4. Settings panel: endpoint, model and API key inputs; key stored
      ONLY in localStorage, sent only to the configured endpoint, never
      logged. Missing key blocks a live run before any network call,
      with a message pointing at Demo Mode.
- [x] 5. Activity log: `{ time, agent, message, status }` entries
      rendered live in the log panel, color-coded by status, newest at
      the bottom; log persisted with state.
- [x] 6. Orchestrator in `js/agents/orchestrator.js`: pipeline state
      machine (idle → extracting → building → quizzing → planning →
      done / error), per-step `start` / `done` log entries, retry up to
      2 times with exponential backoff (1 s, 2 s) on any agent failure,
      `error` state with Retry and Run Demo Mode buttons.
- [x] 7. Extractor Agent in `js/agents/extractor.js`: system prompt,
      syllabus text → entities (concept / skill / formula / example)
      + typed relations, strict JSON output, schema validation
      (unique ids, known types, relations reference existing ids).
- [x] 8. Graph Builder in `js/agents/graphBuilder.js`: dedupe entities
      (same label + type, case-insensitive), drop relations to missing
      nodes, layer nodes 1–6 (course → module → unit → concept →
      sub-concept → ability), DAG validation (no cycles, every node
      reachable from the course root).
- [x] 9. Quiz Agent in `js/agents/quizAgent.js`: system prompt, one MCQ
      (4 choices) + one short-answer question per concept node, batched
      8 concepts per LLM call, schema validation (`nodeId` exists in
      graph, MCQ answer index 0–3).
- [x] 10. Planner Agent in `js/agents/planner.js`: diagnostic scoring
      (correct +25, incorrect −10, clamped 0–100), topological sort by
      `prerequisite` edges then weakest mastery first, sessions with
      minutes (30 sub-concept / 45 concept, +15 if mastery < 30),
      reason and tasks, plan summary.
- [x] 11. Demo Mode in `js/demo.js`: `loadDemoGraph()` /
      `loadDemoQuiz()` / `loadDemoPlan()` fetch `data/demo-*.json`;
      Orchestrator runs the same pipeline steps and log entries with
      no LLM calls and no key. Demo toggle in the top bar.
- [x] 12. Syllabus input panel: paste textarea, `.txt` / `.md` file
      upload (reject > 1 MB and other extensions), "Load sample
      course" from `data/sample-syllabus.md`, empty-input error, clear
      button, Run pipeline button.
- [x] 13. Graph rendering in `js/graph.js`: hand-rolled SVG layered
      layout (one row per layer, course at top), node click → detail
      panel, pan by dragging the background, zoom by wheel and +/-
      buttons (0.3–3x), Fit button, mastery color coding with legend.
- [x] 14. Detail panel: selected node label, layer, type, parent,
      details list, mastery, and its quiz questions; "Quiz this node"
      button.
- [x] 15. Quiz UI in `js/quiz.js`: one question at a time, MCQ choice
      buttons and short-answer input, immediate feedback with
      explanation, mastery update per answer (correct +20, incorrect
      −10, clamped 0–100) with instant graph re-color, diagnostic quiz
      mode (up to 12 questions across modules), end screen with score
      and "Generate study plan" button.
- [x] 16. Study plan view in `js/plan.js`: ordered sessions with
      order, title, minutes, reason and task checklist, total minutes
      and summary; session title links to the node in the graph;
      "Regenerate plan" button.
- [x] 17. Export / import in `js/store.js`: export downloads one
      versioned JSON file (`graphtutor-export.json`) with graph, quiz,
      plan and mastery; import fully validates (version 1, DAG rules,
      question and plan `nodeId`s exist in graph) before replacing
      state; invalid file rejected with a message, state unchanged.
- [x] 18. Demo data files: `data/demo-graph.json` (sample course graph:
      1 course, 5 modules, 14 units, 44 concepts, 127 sub-concepts,
      44 abilities), `data/demo-quiz.json` (MCQ + short per concept),
      `data/demo-plan.json` (ordered sessions with minutes, reasons,
      tasks); all three mutually consistent (same node ids).
- [x] 19. Sample syllabus in `data/sample-syllabus.md`: the real
      《工业互联网数据采集技术》 course text (4 credits / 64 hours,
      5 modules, 14 units) that the live Extractor can turn into the
      demo graph's structure.
- [x] 20. UI polish: English UI chrome, Chinese course content,
      usable at 1280x800, no placeholder text, no dead controls,
      footer help hint.
- [x] 21. Kiro structure: `.kiro/specs/graph-tutor/` (requirements,
      design, tasks), `.kiro/steering/product.md`, README.md (how to
      run, how Demo Mode works).
- [x] 22. Verification: run the acceptance checklist in
      `requirements.md` (all 8 items) — Demo Mode end-to-end with no
      key, graph DAG validation, mastery update + persistence across
      reload, plan ordering, export/import round-trip, invalid import
      rejection, zero console errors from `python3 -m http.server`,
      LLM failure path (bad key) shows Retry / Demo Mode.
- [ ] 23. (Parent agent) Push to public GitHub repo with `/.kiro` at
      root, enable GitHub Pages, record 2–3 min technical walkthrough
      video, fill Devpost form for Zyrelyx (deadline Dec 7, 2026
      13:00 CST).
