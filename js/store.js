/**
 * store.js — persistence for GraphTutor state.
 *
 * State is saved to localStorage after every mutation (main.js calls
 * save(state) whenever the state changes). The API key lives ONLY in
 * localStorage under this key; it is never sent anywhere by this module.
 */

import { validateDAG } from './agents/graphBuilder.js';

export const STORAGE_KEY = 'graphtutor-state-v1';
export const STATE_VERSION = 1;

/** Persist the app state. Returns true on success, false if storage fails. */
export function save(state) {
  try {
    const snapshot = {
      version: STATE_VERSION,
      savedAt: new Date().toISOString(),
      mode: state.mode,
      apiKey: state.apiKey || '',
      endpoint: state.endpoint || '',
      model: state.model || '',
      graph: state.graph,
      quiz: state.quiz,
      plan: state.plan,
      mastery: state.mastery || {},
      answered: state.answered || {},
      log: (state.log || []).slice(-200), // keep the log bounded
    };
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(snapshot));
    return true;
  } catch (err) {
    console.warn('[store] save failed:', err);
    return false;
  }
}

/** Load persisted state, or null when nothing valid is stored. */
export function load() {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null) return null;
    if (parsed.version !== STATE_VERSION) return null;
    return parsed;
  } catch (err) {
    console.warn('[store] load failed:', err);
    return null;
  }
}

/** Remove all persisted state. */
export function clear() {
  try {
    window.localStorage.removeItem(STORAGE_KEY);
    return true;
  } catch (err) {
    console.warn('[store] clear failed:', err);
    return false;
  }
}

/**
 * Export the full state as a downloadable JSON file.
 * Validates the graph shape before exporting.
 */
export function exportJSON(state) {
  if (!state.graph || !Array.isArray(state.graph.nodes)) {
    throw new Error('Nothing to export: no graph in state yet.');
  }
  const payload = {
    version: STATE_VERSION,
    exportedAt: new Date().toISOString(),
    graph: state.graph,
    quiz: state.quiz || null,
    plan: state.plan || null,
    mastery: state.mastery || {},
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `graphtutor-export-${new Date().toISOString().slice(0, 10)}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
  return payload;
}

/**
 * Import state from a user-selected .json file.
 * Validates the payload (must have version + nodes array) BEFORE touching
 * any state: on invalid input it throws and the caller's state is untouched.
 * Resolves with the parsed state object on success.
 */
export function importJSON(file) {
  return new Promise((resolve, reject) => {
    if (!file) {
      reject(new Error('No file selected.'));
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read the selected file.'));
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result));
        validateImport(parsed);
        resolve(parsed);
      } catch (err) {
        reject(err instanceof Error ? err : new Error('Invalid JSON file.'));
      }
    };
    reader.readAsText(file);
  });
}

/**
 * Shared validation for imported payloads (REQ-7.3). Throws on any
 * problem, BEFORE any state is replaced: the caller's state is untouched
 * whenever this throws.
 *
 * Checks, in order:
 *  1. payload is an object with version === 1;
 *  2. graph passes the same DAG validation as graphBuilder.js
 *     (no cycles, all nodes reachable from the root, contains-tree);
 *  3. every quiz question's nodeId exists in the graph;
 *  4. every plan session's nodeId exists in the graph;
 *  5. every mastery key exists in the graph.
 */
export function validateImport(payload) {
  if (typeof payload !== 'object' || payload === null) {
    throw new Error('Import rejected: file is not a JSON object.');
  }
  if (payload.version !== STATE_VERSION) {
    throw new Error(`Import rejected: expected version ${STATE_VERSION}, got ${payload.version}.`);
  }
  if (!payload.graph || !Array.isArray(payload.graph.nodes) || !Array.isArray(payload.graph.edges)) {
    throw new Error('Import rejected: missing graph.nodes / graph.edges arrays.');
  }
  const dag = validateDAG(payload.graph);
  if (!dag.valid) {
    throw new Error(`Import rejected: graph failed DAG validation: ${dag.errors.join(' ')}`);
  }
  const nodeIds = new Set(payload.graph.nodes.map((n) => n.id));
  if (payload.quiz) {
    if (!Array.isArray(payload.quiz.questions)) {
      throw new Error('Import rejected: quiz.questions must be an array.');
    }
    for (const q of payload.quiz.questions) {
      if (!q || typeof q.nodeId !== 'string' || !nodeIds.has(q.nodeId)) {
        throw new Error(`Import rejected: quiz question "${q?.id ?? '?'}" references unknown node "${q?.nodeId}".`);
      }
    }
  }
  if (payload.plan) {
    if (!Array.isArray(payload.plan.sessions)) {
      throw new Error('Import rejected: plan.sessions must be an array.');
    }
    for (const s of payload.plan.sessions) {
      if (!s || typeof s.nodeId !== 'string' || !nodeIds.has(s.nodeId)) {
        throw new Error(`Import rejected: plan session "${s?.order ?? '?'}" references unknown node "${s?.nodeId}".`);
      }
    }
  }
  if (payload.mastery !== undefined && payload.mastery !== null) {
    if (typeof payload.mastery !== 'object' || Array.isArray(payload.mastery)) {
      throw new Error('Import rejected: mastery must be an object keyed by node id.');
    }
    for (const key of Object.keys(payload.mastery)) {
      if (!nodeIds.has(key)) {
        throw new Error(`Import rejected: mastery key "${key}" is not a node in the graph.`);
      }
    }
  }
  return true;
}
