/**
 * demo.js — Demo Mode data loading.
 *
 * Demo Mode runs the full pipeline on pre-baked data files with NO API key.
 * The demo data files are produced by a parallel agent and live at:
 *   data/demo-graph.json, data/demo-quiz.json, data/demo-plan.json
 * They follow the canonical schemas in the project spec (same as the
 * agents' JSON outputs, version 1).
 */

const DEMO_FILES = {
  graph: 'data/demo-graph.json',
  quiz: 'data/demo-quiz.json',
  plan: 'data/demo-plan.json',
};

/** Fetch one demo JSON file and validate its top-level shape. */
async function fetchDemoFile(kind) {
  const path = DEMO_FILES[kind];
  const res = await fetch(path);
  if (!res.ok) {
    throw new Error(`Demo data missing: ${path} (HTTP ${res.status}).`);
  }
  const data = await res.json();
  if (typeof data !== 'object' || data === null || data.version !== 1) {
    throw new Error(`Demo data invalid: ${path} must be a version-1 JSON object.`);
  }
  return data;
}

/**
 * Load all three demo data files in parallel.
 * Resolves with { graph, quiz, plan }.
 * Throws if any file is missing or malformed.
 */
export async function loadDemo() {
  const [graph, quiz, plan] = await Promise.all([
    fetchDemoFile('graph'),
    fetchDemoFile('quiz'),
    fetchDemoFile('plan'),
  ]);
  if (!Array.isArray(graph.nodes) || !Array.isArray(graph.edges)) {
    throw new Error('Demo data invalid: data/demo-graph.json needs nodes and edges arrays.');
  }
  if (!Array.isArray(quiz.questions)) {
    throw new Error('Demo data invalid: data/demo-quiz.json needs a questions array.');
  }
  if (!Array.isArray(plan.sessions)) {
    throw new Error('Demo data invalid: data/demo-plan.json needs a sessions array.');
  }
  return { graph, quiz, plan };
}
