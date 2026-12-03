# Product Steering — GraphTutor

## What it is
GraphTutor is a browser-based multi-agent knowledge graph tutor. A student
pastes a syllabus and watches five AI agents turn it into something they
can actually study from: an interactive layered knowledge graph, a quiz
tied to every concept, and a study plan that tells them what to learn
next and why. It runs entirely in the browser — no account, no install,
no backend.

## Who it is for
- Students with a syllabus and an exam coming up, who need to see how
  the topics connect instead of re-reading a wall of text.
- Self-learners working through a technical course (the built-in sample
  is the real Chinese course 《工业互联网数据采集技术》, 4 credits /
  64 hours) who want a diagnostic quiz and a plan ordered by what they
  must learn first.
- Hackathon judges: the whole value is visible in under a minute —
  open the page, hit Demo Mode, and the graph, quiz and plan are all
  there with no API key and no setup.

## Core value
From syllabus to study plan in one click, and every step is visible.
The activity log shows each agent working — extracting entities, building
and validating the graph, writing questions, planning — so the
multi-agent architecture is not a claim in a README, it is on screen.
And because the graph is a validated DAG, the study plan's order is
real: prerequisites first, weakest mastery first, never a guess.

## Product principles
- **Everything must work.** No placeholder buttons, no "coming soon",
  no fake controls. If it is on screen, it functions.
- **Demo Mode first.** A judge with no API key must see the full product
  in under a minute. Demo Mode is a first-class path, not a fallback.
- **The key stays with the user.** Bring-your-own-key, stored only in
  localStorage, sent only to the user's own LLM endpoint. Never logged,
  never sent anywhere else.
- **Structure is code, content is LLM.** Dedupe, layering, DAG
  validation, plan ordering and session minutes are deterministic code;
  the LLM supplies the content. A bad LLM output is a retry, never a
  broken graph.
- **Show the agents working.** The live activity log is part of the
  product, not a debug view: one `start` and one `done` per agent, in
  order, every run.
- **Honest scope.** One syllabus in, one graph, one quiz set, one plan
  out. Depth over breadth: the DAG validation, the mastery loop and the
  prerequisite-ordered plan all work properly instead of many
  half-finished features.

## Out of scope (deliberately)
- Accounts, cloud sync, or any backend.
- Multi-user or classroom features (shared graphs, teacher dashboards).
- Uploaded PDFs or images (text / Markdown syllabus only).
- Spaced-repetition scheduling beyond the single study plan.
- Any feature that needs a server: everything runs as static files.

## Success criteria for the hackathon demo
- Page loads with zero console errors on a fresh browser, with no API
  key entered.
- A first-time user (or judge) runs Demo Mode and sees the full pipeline
  — log, layered graph, quiz, study plan — within 60 seconds,
  unprompted.
- The demo video (2–3 min) shows: pasting a syllabus, the five agents
  working in the live log, clicking a graph node to open its quiz,
  answering questions and watching mastery colors change, and the study
  plan ordered by prerequisites and weakest mastery.
- The rubric is covered on screen: Architecture (five agents, strict
  JSON schemas, DAG validation), Innovation (agent pipeline + diagnostic
  planning), Utility (real course, real plan), Demo (zero-setup live
  deployment).
