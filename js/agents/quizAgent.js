/**
 * quizAgent.js — Quiz Agent.
 *
 * Generates diagnostic quiz questions anchored to graph nodes, so each
 * answer updates mastery on exactly the node it tests.
 *
 * Quiz JSON shape (version 1):
 * {
 *   "version": 1,
 *   "questions": [
 *     { "id": "q1", "nodeId": "c1", "kind": "mcq",
 *       "question": "…", "choices": ["A", "B", "C", "D"],
 *       "answer": 0, "explanation": "…" },
 *     { "id": "q2", "nodeId": "c1", "kind": "short",
 *       "question": "…", "answer": "…", "explanation": "…" }
 *   ]
 * }
 * "kind" is "mcq" (4 choices, answer = 0-based index) or "short"
 * (answer = expected short text).
 *
 * Targets are ALL layer-4 concept nodes: exactly one MCQ and one
 * short-answer question per concept node (REQ-5.1). Questions are
 * generated in batches of up to 8 concepts per LLM call so responses
 * stay small and failures stay local; a failed batch throws so the
 * Orchestrator retries it. Question ids are deterministic (q1..qn)
 * in node order: the MCQ of a concept first, then its short-answer
 * question.
 */

export const SYSTEM_PROMPT = `You are the Quiz Agent of GraphTutor.
Given a knowledge graph (nodes with layer, type, label, details), generate
diagnostic quiz questions that test understanding of the graph's concepts.

Rules:
- Output STRICT JSON only, no markdown fences, no commentary.
- Every question must reference an existing node id in "nodeId".
- Target every layer-4 concept node in the input; do not generate
  questions for other layers.
- Generate exactly one multiple-choice question and one short-answer
  question per concept node.
- The input gives each concept its two question ids ("mcqId" and
  "shortId"); use exactly those ids in your output.
- Mix "mcq" (exactly 4 choices, "answer" is the 0-based index of the
  correct choice) and "short" (answer is a short expected phrase).
- Distractors in "mcq" must be plausible but clearly wrong.
- Every question needs a one-sentence "explanation" of the correct answer.
- Keep questions in Chinese, matching the course language.`;

/** Concepts per LLM call (design.md: batches of up to 8). */
export const BATCH_SIZE = 8;

/** JSON-shape hint sent with the user message so the model returns the right shape. */
const SCHEMA = {
  type: 'object',
  properties: {
    version: { type: 'number', const: 1 },
    questions: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          nodeId: { type: 'string' },
          kind: { type: 'string', enum: ['mcq', 'short'] },
          question: { type: 'string' },
          choices: { type: 'array', items: { type: 'string' } },
          answer: {},
          explanation: { type: 'string' },
        },
      },
    },
  },
};

/**
 * Validate one batch of generated questions strictly. Every problem is
 * collected and reported in a single descriptive Error (the Orchestrator
 * retries on it).
 *
 * Checks: the batch output is a version-1 object with a questions array;
 * every question id is unique and is one of the ids assigned to this
 * batch; nodeId exists in the graph and matches the node the id was
 * assigned to; kind is mcq|short and matches the assigned id; question
 * and explanation are non-empty; MCQ has exactly 4 non-empty choices
 * with an answer index 0–3; short has a non-empty string answer; each
 * concept in the batch ends up with exactly one MCQ and one short.
 *
 * @param {unknown} out       Parsed JSON returned by the LLM for this batch.
 * @param {Array<object>} spec  Batch spec: [{ nodeId, mcqId, shortId }].
 * @param {Set<string>} nodeIds Ids of all nodes in the graph.
 * @returns {Array<object>} Validated questions, ordered by node then kind.
 * @throws {Error} With all validation problems listed.
 */
function validateBatch(out, spec, nodeIds) {
  const problems = [];
  if (!out || typeof out !== 'object' || Array.isArray(out)) {
    throw new Error('Quiz Agent: LLM output must be a JSON object.');
  }
  if (out.version !== undefined && out.version !== 1) {
    problems.push(`"version" must be 1 (got ${JSON.stringify(out.version)}).`);
  }
  if (!Array.isArray(out.questions)) {
    throw new Error('Quiz Agent: LLM output must have a "questions" array.');
  }

  // What this batch must contain: for each concept, one mcq + one short
  // under the pre-assigned ids.
  const expected = new Map(); // question id -> { nodeId, kind }
  for (const s of spec) {
    expected.set(s.mcqId, { nodeId: s.nodeId, kind: 'mcq' });
    expected.set(s.shortId, { nodeId: s.nodeId, kind: 'short' });
  }

  const seenIds = new Set();
  const found = new Map(); // question id -> question
  for (let i = 0; i < out.questions.length; i++) {
    const q = out.questions[i];
    const where = `questions[${i}]`;
    if (!q || typeof q !== 'object') {
      problems.push(`${where} must be an object.`);
      continue;
    }
    if (typeof q.id !== 'string' || !q.id.trim()) {
      problems.push(`${where} has no non-empty "id".`);
      continue;
    }
    if (seenIds.has(q.id)) {
      problems.push(`Duplicate question id "${q.id}".`);
      continue;
    }
    seenIds.add(q.id);
    const exp = expected.get(q.id);
    if (!exp) {
      problems.push(`Question "${q.id}" was not assigned to this batch.`);
      continue;
    }
    found.set(q.id, q);
    if (q.nodeId !== exp.nodeId) {
      problems.push(
        `Question "${q.id}" has nodeId ${JSON.stringify(q.nodeId)} ` +
          `(expected "${exp.nodeId}").`,
      );
    }
    if (!nodeIds.has(q.nodeId)) {
      problems.push(`Question "${q.id}" references unknown nodeId ${JSON.stringify(q.nodeId)}.`);
    }
    if (q.kind !== exp.kind) {
      problems.push(`Question "${q.id}" has kind ${JSON.stringify(q.kind)} (expected "${exp.kind}").`);
    }
    if (typeof q.question !== 'string' || !q.question.trim()) {
      problems.push(`Question "${q.id}" has an empty "question".`);
    }
    if (typeof q.explanation !== 'string' || !q.explanation.trim()) {
      problems.push(`Question "${q.id}" has an empty "explanation".`);
    }
    if (exp.kind === 'mcq') {
      if (
        !Array.isArray(q.choices) ||
        q.choices.length !== 4 ||
        q.choices.some((c) => typeof c !== 'string' || !c.trim())
      ) {
        problems.push(`MCQ "${q.id}" must have exactly 4 non-empty "choices".`);
      }
      if (!Number.isInteger(q.answer) || q.answer < 0 || q.answer > 3) {
        problems.push(`MCQ "${q.id}" must have an integer "answer" index 0–3.`);
      }
    } else {
      if (typeof q.answer !== 'string' || !q.answer.trim()) {
        problems.push(`Short-answer question "${q.id}" must have a non-empty string "answer".`);
      }
    }
  }
  for (const s of spec) {
    if (!found.has(s.mcqId)) {
      problems.push(`Missing MCQ "${s.mcqId}" for concept "${s.nodeId}".`);
    }
    if (!found.has(s.shortId)) {
      problems.push(`Missing short-answer question "${s.shortId}" for concept "${s.nodeId}".`);
    }
  }

  if (problems.length > 0) {
    throw new Error(`Quiz Agent output failed validation: ${problems.join(' ')}`);
  }

  // Return in deterministic order: node order, MCQ before short-answer.
  const ordered = [];
  for (const s of spec) {
    ordered.push(normalizeQuestion(found.get(s.mcqId)));
    ordered.push(normalizeQuestion(found.get(s.shortId)));
  }
  return ordered;
}

/** Trim question text and return a clean question object. */
function normalizeQuestion(q) {
  const base = {
    id: q.id,
    nodeId: q.nodeId,
    kind: q.kind,
    question: q.question.trim(),
    explanation: q.explanation.trim(),
  };
  if (q.kind === 'mcq') {
    return {
      ...base,
      choices: q.choices.map((c) => c.trim()),
      answer: q.answer,
    };
  }
  return { ...base, answer: q.answer.trim() };
}

/**
 * Generate quiz questions for a graph.
 *
 * @param {object} graph  Canonical Graph JSON.
 * @param {object} llm    Object with a chatJSON(opts) method (see js/llm.js).
 * @returns {Promise<object>} The Quiz JSON ({ version: 1, questions }).
 */
export async function run(graph, llm) {
  if (!graph || !Array.isArray(graph.nodes)) {
    throw new Error('Quiz Agent: graph must have a "nodes" array.');
  }
  if (!llm || typeof llm.chatJSON !== 'function') {
    throw new Error('Quiz Agent: an LLM client with chatJSON is required.');
  }
  const nodeIds = new Set(graph.nodes.map((n) => n.id));
  const targets = graph.nodes.filter((n) => n.layer === 4 && n.type === 'concept');
  if (targets.length === 0) {
    throw new Error('Quiz Agent: graph has no layer-4 concept nodes to quiz.');
  }

  const questions = [];
  let counter = 0;
  for (let i = 0; i < targets.length; i += BATCH_SIZE) {
    const batch = targets.slice(i, i + BATCH_SIZE);
    const spec = batch.map((node) => ({
      nodeId: node.id,
      label: node.label,
      details: Array.isArray(node.details) ? node.details : [],
      mcqId: `q${++counter}`,
      shortId: `q${++counter}`,
    }));
    const user =
      `Generate quiz questions for these concept nodes — one multiple-choice ` +
      `question and one short-answer question per node, using the given ` +
      `question ids:\n${JSON.stringify(spec, null, 2)}`;
    const out = await llm.chatJSON({ system: SYSTEM_PROMPT, user, schema: SCHEMA });
    questions.push(...validateBatch(out, spec, nodeIds));
  }

  return { version: 1, questions };
}
