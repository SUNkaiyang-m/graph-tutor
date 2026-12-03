/**
 * graphBuilder.js — Graph Builder / Validator Agent.
 *
 * Takes the Extractor's output and assembles the canonical Graph JSON,
 * then validates it as a DAG before anything renders.
 *
 * Canonical Graph JSON (version 1):
 * {
 *   "version": 1,
 *   "course": { "id": "course", "title": "工业互联网数据采集技术",
 *               "credits": 4, "hours": 64 },
 *   "nodes": [ { "id": "c1", "label": "…", "layer": 4, "type": "concept",
 *                "parent": "u1", "mastery": 0, "details": ["…"] } ],
 *   "edges": [ { "from": "u1", "to": "c1", "type": "contains" } ]
 * }
 */

export const SYSTEM_PROMPT = `You are the Graph Builder Agent of GraphTutor.
Given the Extractor's JSON (concepts + relations), assemble the canonical
Graph JSON for the course.

Rules:
- Output STRICT JSON only, no markdown fences, no commentary.
- Copy "course" metadata from the input when present; otherwise use
  { "id": "course", "title": "<course title>", "credits": 4, "hours": 64 }.
- Every node gets "mastery": 0 and a "details" array (may be empty).
- Every "contains" edge must form a strict tree: each non-root node has
  exactly one incoming "contains" edge, and the tree must be acyclic.
- "prerequisite" edges must not create cycles and must point from a lower
  layer to the same or a higher layer node.
- "requires-skill" edges point from a concept/sub-concept to an ability node.
- Node ids, layers and types must be preserved verbatim from the input.
- Never invent nodes that are not in the input.`;

/**
 * Validate a graph as a DAG rooted at the course node.
 * Fully implemented — pure function, no LLM needed.
 *
 * Checks:
 *  1. Every edge references existing node ids.
 *  2. No cycles among ALL edges (DFS with visiting/visited sets).
 *  3. Every node is reachable from the course root via any edge type.
 *  4. The "contains" edges form a tree (each non-root node has exactly
 *     one incoming "contains" edge).
 *
 * @param {object} graph  Canonical Graph JSON.
 * @returns {{ valid: boolean, errors: string[] }}
 */
export function validateDAG(graph) {
  const errors = [];
  const nodes = Array.isArray(graph?.nodes) ? graph.nodes : [];
  const edges = Array.isArray(graph?.edges) ? graph.edges : [];
  const ids = new Set(nodes.map((n) => n.id));

  if (nodes.length === 0) {
    return { valid: false, errors: ['Graph has no nodes.'] };
  }

  // 1. Edge endpoints must exist.
  for (const e of edges) {
    if (!ids.has(e.from)) errors.push(`Edge references unknown node "${e.from}".`);
    if (!ids.has(e.to)) errors.push(`Edge references unknown node "${e.to}".`);
  }

  // Build adjacency for cycle detection (only over known nodes).
  const adj = new Map(nodes.map((n) => [n.id, []]));
  for (const e of edges) {
    if (adj.has(e.from) && adj.has(e.to)) adj.get(e.from).push(e.to);
  }

  // 2. Cycle detection via DFS (white/gray/black).
  const state = new Map(); // 0 = unvisited, 1 = visiting, 2 = done
  const stack = [];
  const dfs = (id) => {
    state.set(id, 1);
    stack.push(id);
    for (const next of adj.get(id) || []) {
      const s = state.get(next) || 0;
      if (s === 1) {
        const i = stack.indexOf(next);
        errors.push(`Cycle detected: ${[...stack.slice(i), next].join(' → ')}.`);
      } else if (s === 0) {
        dfs(next);
      }
    }
    stack.pop();
    state.set(id, 2);
  };
  for (const n of nodes) {
    if ((state.get(n.id) || 0) === 0) dfs(n.id);
  }

  // 3. Reachability from the course root.
  const rootId = graph?.course?.id || 'course';
  const root = nodes.find((n) => n.id === rootId) || nodes.find((n) => n.layer === 1);
  if (!root) {
    errors.push('No course root node (layer 1) found.');
  } else {
    const seen = new Set([root.id]);
    const queue = [root.id];
    while (queue.length) {
      for (const next of adj.get(queue.shift()) || []) {
        if (!seen.has(next)) {
          seen.add(next);
          queue.push(next);
        }
      }
    }
    for (const n of nodes) {
      if (!seen.has(n.id)) errors.push(`Node "${n.id}" is not reachable from the course root.`);
    }
  }

  // 4. "contains" edges must form a tree.
  const containsIn = new Map();
  for (const e of edges) {
    if (e.type === 'contains') {
      containsIn.set(e.to, (containsIn.get(e.to) || 0) + 1);
    }
  }
  for (const n of nodes) {
    if (n.id === root?.id) continue;
    const count = containsIn.get(n.id) || 0;
    if (count !== 1) {
      errors.push(`Node "${n.id}" has ${count} incoming "contains" edges (expected exactly 1).`);
    }
  }

  return { valid: errors.length === 0, errors };
}

/**
 * Build and validate the canonical graph from extractor output.
 *
 * Pure deterministic code — the builder never calls the LLM (the `llm`
 * parameter is accepted only so the Orchestrator can call every agent
 * with the same shape; it is ignored). Steps: build the course root,
 * dedupe concepts by (label, type), rewrite relations to surviving ids,
 * drop relations pointing at missing nodes, normalize layers from types,
 * derive exactly one incoming "contains" edge per non-root node from its
 * parent field (missing parents attach to the nearest existing ancestor,
 * else the root), then validate with validateDAG(). On validation
 * failure the reachability repair runs once and the graph is re-validated;
 * if it still fails, an Error listing the validation messages is thrown.
 *
 * @param {object} extracted  Extractor JSON ({ version, course, concepts, relations }).
 * @param {object} llm        Ignored — the builder never calls the LLM.
 * @returns {Promise<object>} The validated canonical Graph JSON.
 */
export async function run(extracted, llm) {
  void llm;

  if (!extracted || typeof extracted !== 'object' || Array.isArray(extracted)) {
    throw new Error('Graph Builder: extractor output must be an object.');
  }
  if (extracted.version !== 1) {
    throw new Error(
      `Graph Builder: extractor output version must be 1 (got ${JSON.stringify(extracted.version)}).`,
    );
  }
  const rawConcepts = extracted.concepts;
  if (!Array.isArray(rawConcepts) || rawConcepts.length === 0) {
    throw new Error('Graph Builder: extractor output has no concepts to build from.');
  }
  const rawRelations = Array.isArray(extracted.relations) ? extracted.relations : [];

  // ---- Course metadata (defaults: 4 credits / 64 hours). ----
  const courseInput =
    extracted.course && typeof extracted.course === 'object' ? extracted.course : {};
  const course = {
    id: 'course',
    title:
      (typeof courseInput.title === 'string' && courseInput.title.trim()) ||
      '未命名课程',
    credits: Number.isFinite(courseInput.credits) ? courseInput.credits : 4,
    hours: Number.isFinite(courseInput.hours) ? courseInput.hours : 64,
  };

  // ---- Dedupe: same (lowercased, trimmed label + type) collapses to one
  // node; the first id wins. Record every raw id's parent so a missing
  // parent can later be walked up its original chain. ----
  const LAYER_BY_TYPE = {
    course: 1,
    module: 2,
    unit: 3,
    concept: 4,
    subconcept: 5,
    ability: 6,
  };
  const idMap = new Map(); // dropped id -> surviving id
  const seenKeys = new Map(); // "label|type" -> surviving id
  const originalParent = new Map(); // any raw id -> its raw parent (or null)
  const nodesById = new Map();

  for (const c of rawConcepts) {
    if (!c || typeof c !== 'object') {
      throw new Error('Graph Builder: every concept must be an object.');
    }
    if (typeof c.id !== 'string' || !c.id.trim()) {
      throw new Error('Graph Builder: every concept needs a non-empty string "id".');
    }
    if (typeof c.label !== 'string' || !c.label.trim()) {
      throw new Error(`Graph Builder: concept "${c.id}" has no non-empty "label".`);
    }
    if (!(c.type in LAYER_BY_TYPE)) {
      throw new Error(
        `Graph Builder: concept "${c.id}" has unknown type ${JSON.stringify(c.type)} ` +
          `(expected one of ${Object.keys(LAYER_BY_TYPE).join(', ')}).`,
      );
    }
    const parent = typeof c.parent === 'string' && c.parent.trim() ? c.parent.trim() : null;
    originalParent.set(c.id, parent);

    // A course-typed concept is the root itself; the root node is built
    // separately below, so it is not added as a second node.
    if (c.id === 'course' || c.type === 'course') {
      if (c.id === 'course' && c.label.trim()) course.title = c.label.trim();
      if (c.id !== 'course') idMap.set(c.id, 'course');
      continue;
    }

    const key = `${c.label.trim().toLowerCase()}|${c.type}`;
    if (seenKeys.has(key)) {
      idMap.set(c.id, seenKeys.get(key));
      continue;
    }
    seenKeys.set(key, c.id);
    nodesById.set(c.id, {
      id: c.id,
      label: c.label.trim(),
      // Normalize the layer from the type when the extractor disagrees.
      layer: LAYER_BY_TYPE[c.type],
      type: c.type,
      parent,
      mastery: 0,
      details: (Array.isArray(c.details) ? c.details : [])
        .filter((d) => typeof d === 'string' && d.trim())
        .map((d) => d.trim()),
    });
  }

  // Rewrite an id through the dedupe map (dropped ids -> surviving id).
  const rewrite = (id) => (typeof id === 'string' ? idMap.get(id) || id : id);

  /**
   * Resolve a node's parent to the nearest existing ancestor: the raw
   * parent (rewritten through the dedupe map) when it exists; otherwise
   * walk up the missing node's own recorded parent chain; a cycle in the
   * chain, or no ancestor at all, attaches the node to the course root.
   */
  function resolveParent(nodeId) {
    const visited = new Set([nodeId]);
    let p = rewrite(originalParent.get(nodeId));
    while (p && p !== 'course') {
      if (visited.has(p)) return 'course'; // cycle in the parent chain
      visited.add(p);
      if (nodesById.has(p)) return p; // nearest existing ancestor
      p = rewrite(originalParent.get(p) ?? null);
    }
    return 'course';
  }

  for (const node of nodesById.values()) {
    node.parent = resolveParent(node.id);
  }

  const root = {
    id: 'course',
    layer: 1,
    type: 'course',
    label: course.title,
    parent: null,
    mastery: 0,
    details: [],
  };
  const nodes = [root, ...nodesById.values()];

  // ---- Edges. "contains" is derived from the resolved parent fields
  // (exactly one incoming edge per non-root node). Prerequisite and
  // requires-skill relations are kept as-is, with ids rewritten to the
  // surviving nodes; relations pointing at missing nodes (and self-loops)
  // are dropped. ----
  const edges = [];
  const edgeKeys = new Set();
  const addEdge = (from, to, type) => {
    const key = `${from}|${to}|${type}`;
    if (edgeKeys.has(key)) return;
    edgeKeys.add(key);
    edges.push({ from, to, type });
  };

  for (const node of nodesById.values()) {
    addEdge(node.parent, node.id, 'contains');
  }
  for (const r of rawRelations) {
    if (!r || typeof r !== 'object') continue;
    if (r.type === 'contains') continue; // derived from parent fields, not copied
    if (r.type !== 'prerequisite' && r.type !== 'requires-skill') continue;
    const from = rewrite(r.from);
    const to = rewrite(r.to);
    if (from === to) continue; // self-loop can never be a valid relation
    if (!nodesById.has(from) && from !== 'course') continue;
    if (!nodesById.has(to) && to !== 'course') continue;
    addEdge(from, to, r.type);
  }

  const graph = { version: 1, course, nodes, edges };

  // ---- Validate as a DAG; on failure try the reachability repair once. ----
  let check = validateDAG(graph);
  if (!check.valid) {
    repairReachability(graph);
    check = validateDAG(graph);
  }
  if (!check.valid) {
    throw new Error(`Graph Builder: graph failed DAG validation: ${check.errors.join(' ')}`);
  }
  return graph;
}

/**
 * Reachability repair (run at most once): every node unreachable from the
 * course root is re-attached under the nearest ancestor on its original
 * parent chain that is reachable, or under the course root when there is
 * none. "contains" edges are rebuilt from the repaired parents.
 *
 * @param {object} graph  Canonical Graph JSON, mutated in place.
 */
function repairReachability(graph) {
  const nodesById = new Map(graph.nodes.map((n) => [n.id, n]));
  const adj = new Map(graph.nodes.map((n) => [n.id, []]));
  for (const e of graph.edges) {
    if (adj.has(e.from) && adj.has(e.to)) adj.get(e.from).push(e.to);
  }
  const reachable = new Set(['course']);
  const queue = ['course'];
  while (queue.length) {
    for (const next of adj.get(queue.shift()) || []) {
      if (!reachable.has(next)) {
        reachable.add(next);
        queue.push(next);
      }
    }
  }

  let repaired = false;
  for (const node of graph.nodes) {
    if (node.id === 'course' || reachable.has(node.id)) continue;
    // Walk the node's parent chain for the nearest reachable ancestor.
    let p = node.parent;
    const visited = new Set([node.id]);
    while (p && p !== 'course' && !reachable.has(p) && !visited.has(p)) {
      visited.add(p);
      p = nodesById.get(p)?.parent ?? null;
    }
    node.parent = p && reachable.has(p) ? p : 'course';
    repaired = true;
  }
  if (!repaired) return;

  graph.edges = graph.edges.filter((e) => e.type !== 'contains');
  const edgeKeys = new Set(graph.edges.map((e) => `${e.from}|${e.to}|${e.type}`));
  for (const node of graph.nodes) {
    if (node.id === 'course') continue;
    const key = `${node.parent}|${node.id}|contains`;
    if (!edgeKeys.has(key)) {
      edgeKeys.add(key);
      graph.edges.push({ from: node.parent, to: node.id, type: 'contains' });
    }
  }
}
