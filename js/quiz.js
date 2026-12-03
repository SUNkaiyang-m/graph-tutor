/**
 * quiz.js — quiz panel rendering + mastery updates.
 *
 * Questions come from the Quiz Agent (or the demo data file). One question
 * is shown at a time (REQ-5.2): the question text, its linked concept,
 * four choice buttons (MCQ) or a text input + Check button (short answer),
 * immediate feedback with the explanation, then a Next button.
 *
 * Answering a question updates the node's mastery in state and persists
 * it via the onMasteryChange callback (main.js wires it to store.save).
 * Mastery deltas (REQ-5.3, design.md):
 *   quiz mode:       correct +20, incorrect −10, clamped 0–100.
 *   diagnostic quiz: correct +25, incorrect −10, clamped 0–100.
 * The two contexts use different deltas on purpose — do not merge them.
 *
 * Session state (current question index, picked diagnostic questions)
 * lives in module-level maps keyed by nodeId + question-id list, so a
 * re-render (e.g. after a mastery change triggers renderAll) does NOT
 * reset the current question.
 */

import { masteryClass } from './graph.js';

/** Quiz-mode mastery deltas. */
const QUIZ_DELTAS = { correct: 20, incorrect: -10 };
/** Diagnostic-mode mastery deltas (planner diagnostic scoring). */
const DIAGNOSTIC_DELTAS = { correct: 25, incorrect: -10 };
/** Diagnostic quiz length cap (REQ-5.5: a short mixed set). */
const DIAGNOSTIC_MAX_QUESTIONS = 12;

/**
 * Active quiz sessions, keyed by `${nodeId ?? 'diagnostic'}::${questionIds}`.
 * Each session: { nodeId, questions, index, diagnostic }.
 */
const sessions = new Map();

/** Mastery change per answered question id: qid -> { nodeId, prev, next, correct }. */
const deltasByQid = new Map();

function sessionKey(nodeId, questionIds) {
  return `${nodeId ?? 'diagnostic'}::${questionIds.join(',')}`;
}

function getOrCreateSession(key, nodeId, questions, diagnostic) {
  let session = sessions.get(key);
  if (!session) {
    session = { nodeId, questions, index: 0, diagnostic };
    sessions.set(key, session);
  }
  return session;
}

/**
 * Pick the diagnostic set: up to 12 questions, one per concept, spread
 * across modules (round-robin over the layer-2 module each concept
 * belongs to), picked deterministically in graph node order.
 */
function pickDiagnosticQuestions(questions, graph) {
  const nodes = graph?.nodes || [];
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const firstByNode = new Map();
  for (const q of questions) {
    if (!firstByNode.has(q.nodeId)) firstByNode.set(q.nodeId, q);
  }
  // Concepts in graph order.
  const concepts = nodes.filter((n) => n.type === 'concept' || n.layer === 4);
  // Group concepts by their layer-2 module ancestor (via the parent chain).
  const moduleOf = (node) => {
    let cur = node;
    const seen = new Set();
    while (cur && cur.layer > 2 && cur.parent && !seen.has(cur.id)) {
      seen.add(cur.id);
      cur = byId.get(cur.parent);
    }
    return cur?.id ?? node.id;
  };
  const groups = new Map();
  for (const c of concepts) {
    const m = moduleOf(c);
    if (!groups.has(m)) groups.set(m, []);
    groups.get(m).push(c);
  }
  const queues = [...groups.values()].map((list) => [...list]);
  const picked = [];
  let round = 0;
  while (picked.length < DIAGNOSTIC_MAX_QUESTIONS) {
    let progressed = false;
    for (const queue of queues) {
      if (picked.length >= DIAGNOSTIC_MAX_QUESTIONS) break;
      const node = queue[round];
      if (!node) continue;
      progressed = true;
      const q = firstByNode.get(node.id);
      if (q) picked.push(q);
    }
    if (!progressed) break;
    round += 1;
  }
  return picked.slice(0, DIAGNOSTIC_MAX_QUESTIONS);
}

/** Normalise for short-answer comparison: trimmed, case-insensitive. */
function normalizeShort(text) {
  return String(text ?? '').trim().toLowerCase();
}

/**
 * Short-answer correctness: exact match after normalising, or substring
 * acceptance — correct when the user's input contains the expected
 * answer, or the expected answer contains the user input (input ≥ 3 chars).
 */
function shortAnswerCorrect(userInput, expected) {
  const u = normalizeShort(userInput);
  const e = normalizeShort(expected);
  if (!u || !e) return false;
  if (u === e) return true;
  if (u.includes(e)) return true;
  return u.length >= 3 && e.includes(u);
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = text;
  return node;
}

function conceptLabel(state, nodeId) {
  const node = state.graph?.nodes?.find((n) => n.id === nodeId);
  return node?.label || nodeId;
}

/**
 * Render the quiz panel: one question at a time, or the diagnostic entry
 * screen when nodeId is null and no diagnostic session is running.
 *
 * @param {HTMLElement} panelEl   The #tab-quiz-panel element.
 * @param {Array<object>} questions  Quiz JSON questions array.
 * @param {string|null} nodeId    Filter to one node, or null for diagnostic.
 * @param {object} state          App state (read: mastery, quiz answers).
 */
export function renderQuiz(panelEl, questions, nodeId, state) {
  panelEl.innerHTML = '';
  const all = Array.isArray(questions) ? questions : [];

  if (!all.length) {
    panelEl.appendChild(el('p', 'hint', 'No quiz questions yet. Run the pipeline to generate them.'));
    return;
  }

  // ---- Diagnostic entry screen (Quiz tab, no node selected). ----
  if (nodeId === null || nodeId === undefined) {
    const key = sessionKey(null, all.map((q) => q.id));
    const existing = sessions.get(key);
    if (!existing) {
      const desc = el('p', null,
        'Take a short diagnostic quiz: up to 12 questions, one per concept, '
        + 'spread across the course modules. Your answers set the starting '
        + 'mastery for each concept and shape your study plan.');
      const btn = el('button', 'btn btn-primary', 'Start diagnostic quiz');
      btn.type = 'button';
      btn.addEventListener('click', () => {
        const picked = pickDiagnosticQuestions(all, state.graph);
        if (!picked.length) {
          panelEl.appendChild(el('p', 'hint', 'No concepts with questions found for a diagnostic quiz.'));
          return;
        }
        getOrCreateSession(key, null, picked, true);
        renderQuiz(panelEl, questions, nodeId, state);
      });
      panelEl.append(desc, btn);
      return;
    }
    renderSession(panelEl, existing, questions, nodeId, state);
    return;
  }

  // ---- Single-node quiz. ----
  const list = all.filter((q) => q.nodeId === nodeId);
  if (!list.length) {
    panelEl.appendChild(el('p', 'hint', 'No questions for this node yet.'));
    return;
  }
  const key = sessionKey(nodeId, list.map((q) => q.id));
  const session = getOrCreateSession(key, nodeId, list, false);
  renderSession(panelEl, session, questions, nodeId, state);
}

function renderSession(panelEl, session, questions, nodeId, state) {
  if (session.index >= session.questions.length) {
    renderEndScreen(panelEl, session, questions, nodeId, state);
    return;
  }

  const q = session.questions[session.index];
  const answered = state.answered?.[q.id];
  const total = session.questions.length;
  const position = el('p', 'node-meta',
    `Question ${session.index + 1} of ${total}${session.diagnostic ? ' · Diagnostic' : ''}`);
  const concept = el('p', 'node-meta', `Concept: ${conceptLabel(state, q.nodeId)}`);
  const title = el('p', 'quiz-question-text', q.question);

  const block = el('div', 'quiz-question');
  block.dataset.qid = q.id;
  block.append(position, concept, title);

  const rerender = () => renderQuiz(panelEl, questions, nodeId, state);

  if (q.kind === 'mcq') {
    renderMcq(block, q, answered, state, session, rerender);
  } else {
    renderShort(block, q, answered, state, session, rerender);
  }

  if (answered !== undefined) {
    if (q.explanation) {
      block.appendChild(el('p', 'quiz-feedback', q.explanation));
    }
    const nextBtn = el('button', 'btn btn-primary',
      session.index + 1 >= total ? 'See results' : 'Next question');
    nextBtn.type = 'button';
    nextBtn.addEventListener('click', () => {
      session.index += 1;
      renderQuiz(panelEl, questions, nodeId, state);
    });
    block.appendChild(nextBtn);
  }

  panelEl.appendChild(block);
}

function renderMcq(block, q, answered, state, session, rerender) {
  (q.choices || []).forEach((choice, i) => {
    const btn = el('button', 'choice-btn', choice);
    btn.type = 'button';
    if (answered !== undefined) {
      btn.disabled = true;
      if (i === q.answer) btn.classList.add('correct');
      if (i === answered.answer) {
        btn.classList.add(answered.correct ? 'correct' : 'wrong');
      }
    } else {
      btn.addEventListener('click', () => {
        answerQuestion(q.id, i, state, { diagnostic: session.diagnostic });
        rerender();
      });
    }
    block.appendChild(btn);
  });
  if (answered !== undefined) {
    block.appendChild(el('p', 'quiz-feedback',
      answered.correct ? 'Correct!' : `Incorrect — the correct answer is: ${q.choices?.[q.answer] ?? ''}`));
  }
}

function renderShort(block, q, answered, state, session, rerender) {
  const input = document.createElement('input');
  input.type = 'text';
  input.className = 'short-answer-input';
  input.placeholder = 'Type your answer…';
  input.setAttribute('aria-label', 'Your answer');
  const checkBtn = el('button', 'btn btn-primary', 'Check');
  checkBtn.type = 'button';

  if (answered !== undefined) {
    input.value = String(answered.answer ?? '');
    input.disabled = true;
    checkBtn.disabled = true;
    block.appendChild(el('p', 'quiz-feedback',
      answered.correct ? 'Correct!' : `Incorrect — expected: ${q.answer}`));
  } else {
    const submit = () => {
      answerQuestion(q.id, input.value, state, { diagnostic: session.diagnostic });
      rerender();
    };
    checkBtn.addEventListener('click', submit);
    input.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter') submit();
    });
  }
  block.append(input, checkBtn);
}

function renderEndScreen(panelEl, session, questions, nodeId, state) {
  const answered = state.answered || {};
  const qs = session.questions;
  const correctCount = qs.filter((q) => answered[q.id]?.correct).length;

  panelEl.appendChild(el('h3', 'quiz-end-title',
    session.diagnostic ? 'Diagnostic complete!' : 'Quiz complete!'));
  panelEl.appendChild(el('p', null, `Score: ${correctCount} / ${qs.length} correct.`));

  // Per-node mastery changes for this session.
  const byNode = new Map();
  for (const q of qs) {
    const d = deltasByQid.get(q.id);
    if (!d) continue;
    const entry = byNode.get(d.nodeId) || { from: d.prev, to: d.next, delta: 0 };
    entry.to = d.next;
    entry.delta += d.next - d.prev;
    byNode.set(d.nodeId, entry);
  }
  if (byNode.size) {
    const heading = el('p', null, 'Mastery changes:');
    const ul = document.createElement('ul');
    for (const [nodeId, change] of byNode) {
      const sign = change.delta >= 0 ? '+' : '';
      const li = document.createElement('li');
      li.textContent = `${conceptLabel(state, nodeId)}: ${change.from}% → ${change.to}% (${sign}${change.delta})`;
      ul.appendChild(li);
    }
    panelEl.append(heading, ul);
  } else {
    panelEl.appendChild(el('p', 'hint', 'No mastery changes recorded for this session.'));
  }

  const planBtn = el('button', 'btn btn-primary', 'Generate study plan');
  planBtn.type = 'button';
  planBtn.addEventListener('click', () => { state.onGeneratePlan?.(); });
  const restartBtn = el('button', 'btn btn-secondary', 'Restart quiz');
  restartBtn.type = 'button';
  restartBtn.addEventListener('click', () => {
    for (const q of qs) {
      if (state.answered) delete state.answered[q.id];
      deltasByQid.delete(q.id);
    }
    session.index = 0;
    state.onMasteryChange?.(state);
    // Re-render directly too: onMasteryChange may be a no-op in some hosts.
    renderQuiz(panelEl, questions, nodeId, state);
  });
  panelEl.append(planBtn, restartBtn);
}

/**
 * Record an answer and update mastery for the question's node.
 * Correct quiz answer → +20 mastery; correct diagnostic answer → +25;
 * incorrect → −10 in both contexts; clamped 0–100. Already-answered
 * questions return the stored result without changing mastery again.
 * Calls onMasteryChange(state) so main.js can persist and re-render.
 *
 * @param {string} qid      Question id.
 * @param {number|string} answer  Chosen choice index (mcq) or text (short).
 * @param {object} state    App state; must have quiz, mastery, answered,
 *                          and onMasteryChange (set by main.js).
 * @param {object} [opts]   { diagnostic: true } for diagnostic scoring.
 * @returns {boolean} True when the answer was correct.
 */
export function answerQuestion(qid, answer, state, opts = {}) {
  const question = (state.quiz?.questions || []).find((q) => q.id === qid);
  if (!question) throw new Error(`Unknown question id: ${qid}`);
  if (state.answered?.[qid] !== undefined) return state.answered[qid].correct;

  const correct = question.kind === 'mcq'
    ? answer === question.answer
    : shortAnswerCorrect(answer, question.answer);

  state.answered = state.answered || {};
  state.answered[qid] = { answer, correct, at: new Date().toISOString() };

  const deltas = opts.diagnostic ? DIAGNOSTIC_DELTAS : QUIZ_DELTAS;
  const nodeId = question.nodeId;
  const prev = typeof state.mastery?.[nodeId] === 'number' ? state.mastery[nodeId] : 0;
  const next = Math.min(100, Math.max(0, prev + (correct ? deltas.correct : deltas.incorrect)));
  state.mastery = { ...(state.mastery || {}), [nodeId]: next };
  deltasByQid.set(qid, { nodeId, prev, next, correct });

  // Keep the node's own mastery field in sync for the graph renderer.
  const node = state.graph?.nodes?.find((n) => n.id === nodeId);
  if (node) node.mastery = next;

  state.onMasteryChange?.(state);
  return correct;
}

/** Mastery bucket helper, re-exported for panel code. */
export { masteryClass };
