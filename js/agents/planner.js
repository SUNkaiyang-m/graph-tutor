/**
 * planner.js — Planner Agent.
 *
 * Turns the graph + diagnostic quiz results into an ordered study plan:
 * sessions sorted by prerequisite order, weakest mastery first within
 * each prerequisite tier.
 *
 * Plan JSON shape (version 1):
 * {
 *   "version": 1,
 *   "generatedFrom": "diagnostic",
 *   "sessions": [
 *     { "order": 1, "nodeId": "c3", "title": "…", "minutes": 45,
 *       "reason": "prerequisite for X; mastery 20%", "tasks": ["…"] }
 *   ],
 *   "summary": "…"
 * }
 */

export const SYSTEM_PROMPT = `You are the Planner Agent of GraphTutor.
Given a knowledge graph and the learner's per-node mastery scores
(from quiz results), produce a personalized study plan.

Rules:
- Output STRICT JSON only, no markdown fences, no commentary.
- "generatedFrom" must be "diagnostic".
- One session per weak node (mastery below 80%), ordered by prerequisite
  order: a node must appear before any node that depends on it.
- Within the same prerequisite tier, weakest mastery first.
- Each session: "order" (1-based), "nodeId", "title" (node label),
  "minutes" (30 for a sub-concept, 45 for a concept, +15 if mastery is
  below 30%), "reason" (why this node now, naming the prerequisite it
  unlocks and the current mastery percentage), "tasks" (2–4 concrete
  study tasks, in Chinese).
- "summary" is a 2–3 sentence overview of the plan in Chinese.
- Do not schedule nodes with mastery 80% or above.`;

/**
 * Order study sessions: topological order by prerequisite edges, with
 * weakest mastery first within each prerequisite tier.
 * Fully implemented — pure function, no LLM needed.
 *
 * @param {Array<object>} nodes    Graph nodes ({ id, ... }).
 * @param {Array<object>} edges    Graph edges ({ from, to, type }).
 * @param {object} mastery         Map of nodeId -> mastery score (0–100).
 * @returns {string[]} Ordered list of node ids (Kahn's algorithm, tier by tier).
 */
export function orderPlan(nodes, edges, mastery) {
  const ids = nodes.map((n) => n.id);
  const idSet = new Set(ids);

  // Prerequisite edges only: from must come before to.
  const prereq = new Map(ids.map((id) => [id, new Set()]));
  const dependents = new Map(ids.map((id) => [id, []]));
  for (const e of edges || []) {
    if (e.type !== 'prerequisite') continue;
    if (!idSet.has(e.from) || !idSet.has(e.to)) continue;
    if (e.from === e.to) continue;
    prereq.get(e.to).add(e.from);
    dependents.get(e.from).push(e.to);
  }

  const score = (id) => {
    const m = mastery?.[id];
    return typeof m === 'number' ? m : 0;
  };

  // Kahn's algorithm, processed tier by tier. Within a tier (all nodes
  // whose prerequisites are already placed), weakest mastery goes first;
  // ties break by node id for a stable order.
  const placed = [];
  const remaining = new Set(ids);
  while (remaining.size > 0) {
    const tier = [...remaining].filter((id) => {
      for (const p of prereq.get(id)) {
        if (remaining.has(p)) return false;
      }
      return true;
    });
    if (tier.length === 0) {
      // Cycle among remaining prerequisites: fall back to weakest-first
      // so the plan still completes instead of hanging.
      tier.push(
        [...remaining].sort((a, b) => score(a) - score(b) || a.localeCompare(b))[0],
      );
    }
    tier.sort((a, b) => score(a) - score(b) || a.localeCompare(b));
    for (const id of tier) {
      placed.push(id);
      remaining.delete(id);
    }
  }
  return placed;
}

/**
 * Generate a study plan from the graph and quiz results.
 *
 * Ordering and minutes are computed deterministically in code (see
 * buildPlanSessions); the LLM is never asked to decide the order. The
 * LLM is called at most once, best-effort, only to word the summary —
 * if that call fails or returns no usable summary, the templated summary
 * from buildPlanSessions is kept and the plan still succeeds.
 *
 * Diagnostic scoring (+25 / −10 per answer) is NOT done here: it is
 * applied when diagnostic answers are recorded (see quiz.js). This
 * function only consumes the resulting mastery map.
 *
 * @param {object} graph        Canonical Graph JSON.
 * @param {object} quizResults  Map of nodeId -> mastery score (0–100).
 * @param {object} [llm]        Optional object with a chatJSON(opts) method.
 * @returns {Promise<object>} The Plan JSON (see shape above).
 */
export async function run(graph, quizResults, llm) {
  if (!graph || !Array.isArray(graph.nodes)) {
    throw new Error('Planner: graph must have a "nodes" array.');
  }
  const mastery =
    quizResults && typeof quizResults === 'object' ? quizResults : {};
  const { sessions, summary: templatedSummary } = buildPlanSessions(graph, mastery);

  let summary = templatedSummary;
  if (llm && typeof llm.chatJSON === 'function') {
    try {
      const out = await llm.chatJSON({
        system: SYSTEM_PROMPT,
        user:
          `Word a 2–3 sentence Chinese summary for the study plan below. ` +
          `Do not change the session order, minutes or tasks — only write ` +
          `the "summary" text, stating the total sessions, total minutes, ` +
          `and the weakest area.\n\nSessions (in order):\n` +
          `${JSON.stringify(sessions, null, 2)}\n\nMastery map:\n` +
          `${JSON.stringify(mastery)}`,
        schema: {
          type: 'object',
          properties: { summary: { type: 'string' } },
        },
      });
      if (out && typeof out.summary === 'string' && out.summary.trim().length >= 10) {
        summary = out.summary.trim();
      }
    } catch {
      // Best effort only: a summary failure never fails the plan.
    }
  }

  return { version: 1, generatedFrom: 'diagnostic', sessions, summary };
}

/** Mastery below this threshold gets a study session (design.md / REQ-6). */
const MASTERY_THRESHOLD = 80;

/**
 * Build the ordered study sessions for a graph + mastery map.
 * Pure function, no LLM: ordering comes from orderPlan() (prerequisites
 * first, weakest mastery first within a tier), minutes are 30 for a
 * sub-concept / 45 for a concept, +15 when mastery is below 30.
 *
 * @param {object} graph    Canonical Graph JSON.
 * @param {object} mastery  Map of nodeId -> mastery score (0–100).
 * @returns {{ sessions: Array<object>, summary: string }}
 */
export function buildPlanSessions(graph, mastery) {
  const nodes = Array.isArray(graph?.nodes) ? graph.nodes : [];
  const edges = Array.isArray(graph?.edges) ? graph.edges : [];
  const nodeById = new Map(nodes.map((n) => [n.id, n]));
  const score = (id) => {
    const m = mastery?.[id];
    return typeof m === 'number' && Number.isFinite(m)
      ? Math.max(0, Math.min(100, m))
      : 0;
  };

  // Reverse prerequisite edges: for each node, the dependents it unlocks.
  const unlocks = new Map(); // nodeId -> [dependent labels]
  for (const e of edges) {
    if (!e || e.type !== 'prerequisite') continue;
    if (!nodeById.has(e.from) || !nodeById.has(e.to)) continue;
    if (e.from === e.to) continue;
    if (!unlocks.has(e.from)) unlocks.set(e.from, []);
    unlocks.get(e.from).push(nodeById.get(e.to).label);
  }

  // One session per concept / sub-concept node below the threshold, in
  // the deterministic prerequisite-first, weakest-first order.
  const ordered = orderPlan(nodes, edges, mastery);
  const sessionNodes = ordered
    .map((id) => nodeById.get(id))
    .filter(
      (n) =>
        n &&
        (n.type === 'concept' || n.type === 'subconcept') &&
        score(n.id) < MASTERY_THRESHOLD,
    );

  const sessions = sessionNodes.map((node, i) => {
    const m = score(node.id);
    const minutes = (node.type === 'subconcept' ? 30 : 45) + (m < 30 ? 15 : 0);
    const dependents = (unlocks.get(node.id) || []).slice(0, 2);
    const reason =
      dependents.length > 0
        ? `前置知识：解锁「${dependents.join('」「')}」；当前掌握度 ${m}%`
        : `当前掌握度 ${m}%，需先夯实本节再进入后续内容`;
    return {
      order: i + 1,
      nodeId: node.id,
      title: node.label,
      minutes,
      reason,
      tasks: buildTasks(node, dependents, m),
    };
  });

  const totalMinutes = sessions.reduce((sum, s) => sum + s.minutes, 0);
  let summary;
  if (sessions.length === 0) {
    summary =
      '全部概念的掌握度均已达到 80% 以上，暂无需要安排的学习单元。可以直接进入测验巩固，或开始下一门课程的学习。';
  } else {
    const weakest = sessions.reduce((a, b) =>
      score(a.nodeId) <= score(b.nodeId) ? a : b,
    );
    summary =
      `本次学习计划共 ${sessions.length} 个学习单元，总计 ${totalMinutes} 分钟，` +
      `按前置知识顺序排列、同层内最薄弱的优先。` +
      `最薄弱的是「${weakest.title}」（掌握度 ${score(weakest.nodeId)}%），` +
      `建议先完成该单元，再按顺序推进后续内容。`;
  }
  return { sessions, summary };
}

/**
 * Build 2–4 concrete Chinese tasks for one session, from the node's own
 * details and its quiz (every concept carries 1 MCQ + 1 short-answer
 * question, REQ-5.1).
 */
function buildTasks(node, dependents, masteryScore) {
  const details = (Array.isArray(node.details) ? node.details : [])
    .filter((d) => typeof d === 'string' && d.trim())
    .map((d) => d.trim());
  const tasks = [
    details[0]
      ? `复习「${node.label}」的核心要点：${details[0]}`
      : `复习「${node.label}」的核心要点`,
    '完成本节 2 道测验题（选择题 1 道、简答题 1 道），答错的题对照解析重做',
  ];
  if (details.length > 1) {
    tasks.push(`结合示例加深理解：${details[1]}`);
  }
  if (masteryScore < 30) {
    tasks.push(`用自己的话复述「${node.label}」的关键内容，直到不看资料也能说清楚`);
  }
  if (dependents.length > 0 && tasks.length < 4) {
    tasks.push(`学完后进入「${dependents[0]}」的学习`);
  }
  return tasks.slice(0, 4);
}
