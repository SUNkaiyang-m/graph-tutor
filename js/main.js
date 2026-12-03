/**
 * main.js — GraphTutor app bootstrap.
 *
 * Owns the single `state` object and wires every UI control to the
 * modules (llm, agents, graph, quiz, plan, store, demo). After every
 * mutation, state is autosaved via store.save(state).
 */

import { chatJSON, DEFAULT_ENDPOINT, DEFAULT_MODEL } from './llm.js';
import { runPipeline } from './agents/orchestrator.js';
import { run as planStudy, buildPlanSessions } from './agents/planner.js';
import { renderGraph, attachPanZoom, masteryClass } from './graph.js';
import { renderQuiz } from './quiz.js';
import { renderPlan } from './plan.js';
import { save, load, clear, exportJSON, importJSON } from './store.js';

/** Single source of truth for the app. */
const state = {
  mode: 'demo', // 'demo' | 'live'
  apiKey: '',
  endpoint: DEFAULT_ENDPOINT,
  model: DEFAULT_MODEL,
  graph: null, // canonical Graph JSON
  quiz: null, // Quiz JSON
  plan: null, // Plan JSON
  mastery: {}, // nodeId -> 0..100
  selectedNode: null,
  answered: {}, // qid -> { answer, correct, at }
  log: [], // activity log entries { time, agent, message, status }
  // Callback invoked by quiz.js after a mastery change.
  onMasteryChange: null,
  // Callback invoked by quiz.js end screens ("Generate study plan").
  onGeneratePlan: null,
};

/**
 * Real LLM client for the agents: delegates to js/llm.js chatJSON with
 * the endpoint/model/apiKey currently in state (REQ-3.1/3.2).
 */
const llmClient = {
  chatJSON: ({ system, user, schema }) => chatJSON({
    endpoint: state.endpoint || DEFAULT_ENDPOINT,
    model: state.model || DEFAULT_MODEL,
    apiKey: state.apiKey,
    system,
    user,
    schema,
  }),
};

/* ---------------- Element refs ---------------- */
const $ = (id) => document.getElementById(id);
const els = {
  modeDemo: $('mode-demo'),
  modeLive: $('mode-live'),
  btnApiKey: $('btn-api-key'),
  btnExport: $('btn-export'),
  btnImport: $('btn-import'),
  btnReset: $('btn-reset'),
  syllabusInput: $('syllabus-input'),
  fileUpload: $('file-upload'),
  btnSample: $('btn-sample'),
  apiKeyInput: $('api-key-input'),
  endpointInput: $('endpoint-input'),
  modelInput: $('model-input'),
  btnRun: $('btn-run'),
  btnClearInput: $('btn-clear-input'),
  pipelineStatus: $('pipeline-status'),
  pipelineRecovery: $('pipeline-recovery'),
  btnRetry: $('btn-retry'),
  btnRunDemo: $('btn-run-demo'),
  svg: $('graph-svg'),
  graphEmpty: $('graph-empty'),
  layerFilters: $('layer-filters'),
  btnZoomIn: $('btn-zoom-in'),
  btnZoomOut: $('btn-zoom-out'),
  btnZoomReset: $('btn-zoom-reset'),
  tabNode: $('tab-node'),
  tabQuiz: $('tab-quiz'),
  tabPlan: $('tab-plan'),
  tabNodePanel: $('tab-node-panel'),
  tabQuizPanel: $('tab-quiz-panel'),
  tabPlanPanel: $('tab-plan-panel'),
  agentLog: $('agent-log'),
  btnClearLog: $('btn-clear-log'),
};

let panZoom = null;

/* ---------------- Persistence ---------------- */

function persist() {
  save(state);
}

/* ---------------- Activity log ---------------- */

function pushLog(entry) {
  state.log.push(entry);
  if (state.log.length > 200) state.log = state.log.slice(-200);
  renderLogEntry(entry);
  persist();
}

function renderLogEntry(entry) {
  const li = document.createElement('li');
  li.className = `status-${entry.status}`;
  const time = document.createElement('span');
  time.className = 'log-time';
  time.textContent = new Date(entry.time).toLocaleTimeString();
  const agent = document.createElement('span');
  agent.className = 'log-agent';
  agent.textContent = `[${entry.agent}]`;
  const msg = document.createElement('span');
  msg.textContent = entry.message;
  li.append(time, agent, msg);
  els.agentLog.appendChild(li);
  els.agentLog.scrollTop = els.agentLog.scrollHeight;
}

function renderLog() {
  els.agentLog.innerHTML = '';
  for (const entry of state.log) renderLogEntry(entry);
}

/* ---------------- Status ---------------- */

function setStatus(text, kind = '') {
  els.pipelineStatus.textContent = text;
  els.pipelineStatus.className = `status ${kind}`.trim();
}

/** Show/hide the Retry / Run Demo Mode recovery buttons (REQ-3.5). */
function showRecovery(show) {
  els.pipelineRecovery.hidden = !show;
}

/* ---------------- Graph + panels ---------------- */

function visibleLayers() {
  const set = new Set();
  els.layerFilters.querySelectorAll('input[data-layer]').forEach((cb) => {
    if (cb.checked) set.add(Number(cb.dataset.layer));
  });
  return set;
}

function renderAll() {
  if (state.graph) {
    els.graphEmpty.style.display = 'none';
    renderGraph(els.svg, state.graph, {
      onSelect: selectNode,
      visibleLayers: visibleLayers(),
      mastery: state.mastery,
      selectedId: state.selectedNode?.id,
    });
  } else {
    els.graphEmpty.style.display = 'flex';
    els.svg.querySelector('#graph-viewport').innerHTML = '';
  }
  renderNodePanel();
  renderQuizPanel();
  renderPlanPanel();
}

function selectNode(node) {
  state.selectedNode = node;
  renderAll();
  persist();
  switchTab('node');
}

function renderNodePanel() {
  const panel = els.tabNodePanel;
  const node = state.selectedNode;
  if (!node) {
    panel.innerHTML = '<p class="hint">Click a node in the graph to see its details.</p>';
    return;
  }
  const m = state.mastery[node.id] ?? node.mastery ?? 0;
  panel.innerHTML = '';
  const title = document.createElement('h3');
  title.className = 'node-title';
  title.textContent = node.label || node.id;
  const meta = document.createElement('p');
  meta.className = 'node-meta';
  meta.textContent = `Layer ${node.layer} · ${node.type || 'concept'} · id ${node.id}`;
  const masteryLabel = document.createElement('p');
  masteryLabel.textContent = `Mastery: ${m}%`;
  const bar = document.createElement('div');
  bar.className = 'mastery-bar';
  const fill = document.createElement('span');
  fill.className = masteryClass(m);
  fill.style.width = `${m}%`;
  bar.appendChild(fill);
  panel.append(title, meta, masteryLabel, bar);

  if (Array.isArray(node.details) && node.details.length) {
    const ul = document.createElement('ul');
    ul.className = 'detail-list';
    for (const d of node.details) {
      const li = document.createElement('li');
      li.textContent = d;
      ul.appendChild(li);
    }
    panel.appendChild(ul);
  }

  // Incoming / outgoing edges for this node (REQ-4.4).
  const graph = state.graph;
  if (graph && Array.isArray(graph.edges)) {
    const byId = new Map((graph.nodes || []).map((n) => [n.id, n]));
    const labelOf = (id) => byId.get(id)?.label || id;
    const incoming = graph.edges.filter((e) => e.to === node.id);
    const outgoing = graph.edges.filter((e) => e.from === node.id);
    const sections = [
      ['Prerequisites (learn first)', incoming.filter((e) => e.type === 'prerequisite').map((e) => labelOf(e.from))],
      ['Unlocks (required for)', outgoing.filter((e) => e.type === 'prerequisite').map((e) => labelOf(e.to))],
      ['Contains', outgoing.filter((e) => e.type === 'contains').map((e) => labelOf(e.to))],
      ['Part of', incoming.filter((e) => e.type === 'contains').map((e) => labelOf(e.from))],
      ['Requires skill', outgoing.filter((e) => e.type === 'requires-skill').map((e) => labelOf(e.to))],
      ['Needed by', incoming.filter((e) => e.type === 'requires-skill').map((e) => labelOf(e.from))],
    ];
    for (const [heading, labels] of sections) {
      if (!labels.length) continue;
      const h = document.createElement('h4');
      h.textContent = heading;
      const ul = document.createElement('ul');
      ul.className = 'edge-list';
      for (const label of labels) {
        const li = document.createElement('li');
        li.textContent = label;
        ul.appendChild(li);
      }
      panel.append(h, ul);
    }
  }

  // Single-node quiz for this node (REQ-5.5).
  if (state.quiz && Array.isArray(state.quiz.questions)
    && state.quiz.questions.some((q) => q.nodeId === node.id)) {
    const quizBtn = document.createElement('button');
    quizBtn.type = 'button';
    quizBtn.className = 'btn btn-primary';
    quizBtn.textContent = 'Quiz this node';
    quizBtn.addEventListener('click', () => {
      switchTab('quiz');
      renderQuizPanel();
    });
    panel.appendChild(quizBtn);
  }
}

function renderQuizPanel() {
  if (!state.quiz) {
    els.tabQuizPanel.innerHTML = '<p class="hint">Run the pipeline to generate quiz questions.</p>';
    return;
  }
  renderQuiz(els.tabQuizPanel, state.quiz.questions, state.selectedNode?.id ?? null, state);
}

function renderPlanPanel() {
  renderPlan(els.tabPlanPanel, state.plan, {
    onSelectNode: (nodeId) => {
      const node = state.graph?.nodes?.find((n) => n.id === nodeId);
      if (node) selectNode(node);
    },
    onQuizNode: (nodeId) => {
      const node = state.graph?.nodes?.find((n) => n.id === nodeId);
      if (!node) return;
      state.selectedNode = node;
      renderAll();
      persist();
      switchTab('quiz');
    },
    onRegenerate: () => { void regeneratePlan(); },
  });
}

/* ---------------- Tabs ---------------- */

function switchTab(name) {
  const map = {
    node: [els.tabNode, els.tabNodePanel],
    quiz: [els.tabQuiz, els.tabQuizPanel],
    plan: [els.tabPlan, els.tabPlanPanel],
  };
  for (const [key, [btn, panel]] of Object.entries(map)) {
    btn.classList.toggle('active', key === name);
    panel.classList.toggle('active', key === name);
  }
}

/* ---------------- Mode ---------------- */

function setMode(mode) {
  state.mode = mode;
  els.modeDemo.classList.toggle('active', mode === 'demo');
  els.modeLive.classList.toggle('active', mode === 'live');
  const live = mode === 'live';
  els.apiKeyInput.disabled = !live;
  els.endpointInput.disabled = !live;
  els.modelInput.disabled = !live;
  setStatus(mode === 'demo'
    ? 'Demo Mode — runs on pre-baked data, no API key needed.'
    : 'Live Mode — needs an API key; calls the configured LLM endpoint.');
  pushLog({ time: new Date().toISOString(), agent: 'orchestrator', message: `Mode set to ${mode}.`, status: 'done' });
  persist();
}

/* ---------------- Pipeline ---------------- */

async function runPipelineFromUI() {
  if (state.mode === 'live' && !state.apiKey.trim()) {
    setStatus('Live Mode needs an API key. Add one in the left panel or switch to Demo Mode.', 'error');
    pushLog({ time: new Date().toISOString(), agent: 'orchestrator', message: 'Live run blocked: no API key set.', status: 'error' });
    showRecovery(true);
    return;
  }
  const syllabus = els.syllabusInput.value.trim();
  if (state.mode === 'live' && !syllabus) {
    setStatus('Paste syllabus text or load the sample course first.', 'error');
    return;
  }

  els.btnRun.disabled = true;
  showRecovery(false);
  setStatus('Pipeline running…', 'running');
  pushLog({ time: new Date().toISOString(), agent: 'orchestrator', message: 'Pipeline started.', status: 'start' });

  try {
    const { graph, quiz, plan } = await runPipeline(syllabus, {
      mode: state.mode,
      llm: llmClient,
      onLog: pushLog,
      onState: (s) => setStatus(`Pipeline: ${s}…`, s === 'failed' ? 'error' : 'running'),
    });
    state.graph = graph;
    state.quiz = quiz;
    state.plan = plan;
    state.mastery = {};
    for (const n of graph.nodes || []) {
      state.mastery[n.id] = n.mastery ?? 0;
    }
    state.selectedNode = null;
    state.answered = {};
    renderAll();
    panZoom?.reset();
    setStatus('Pipeline complete — graph, quiz and study plan ready.', 'done');
  } catch (err) {
    setStatus(`Pipeline failed: ${err.message}`, 'error');
    showRecovery(true);
  } finally {
    els.btnRun.disabled = false;
    persist();
  }
}

/* ---------------- Study plan regeneration (REQ-6.5) ---------------- */

/** Validate a planner result before it replaces the current plan. */
function validatePlanResult(plan) {
  if (!plan || typeof plan !== 'object') throw new Error('Planner returned no plan.');
  if (!Array.isArray(plan.sessions)) throw new Error('Planner returned a plan without a sessions array.');
  const nodeIds = new Set((state.graph?.nodes || []).map((n) => n.id));
  for (const s of plan.sessions) {
    if (!s || typeof s.nodeId !== 'string' || !nodeIds.has(s.nodeId)) {
      throw new Error(`Planner session references unknown node "${s?.nodeId}".`);
    }
    if (typeof s.minutes !== 'number' || s.minutes <= 0) {
      throw new Error(`Planner session for node "${s.nodeId}" has no valid duration.`);
    }
  }
  return plan;
}

/**
 * Re-run the Planner with current mastery and replace the plan.
 * Live Mode calls the Planner Agent via the LLM; Demo Mode uses the pure
 * buildPlanSessions function (no LLM call).
 */
async function regeneratePlan() {
  if (!state.graph) {
    setStatus('No graph yet — run the pipeline first.', 'error');
    return;
  }
  setStatus('Regenerating study plan…', 'running');
  try {
    let result;
    if (state.mode === 'live') {
      result = await planStudy(state.graph, state.mastery, llmClient);
    } else {
      result = buildPlanSessions(state.graph, state.mastery);
    }
    // buildPlanSessions returns { sessions, summary }; planStudy returns
    // the full Plan JSON — normalise both to Plan JSON.
    const plan = {
      version: result.version ?? 1,
      generatedFrom: result.generatedFrom ?? 'diagnostic',
      sessions: result.sessions,
      summary: result.summary ?? '',
    };
    state.plan = validatePlanResult(plan);
    renderPlanPanel();
    switchTab('plan');
    setStatus('Study plan regenerated.', 'done');
    persist();
  } catch (err) {
    setStatus(`Could not regenerate plan: ${err.message}`, 'error');
  }
}

/* ---------------- Sample course ---------------- */

async function loadSampleCourse() {
  try {
    const res = await fetch('data/sample-syllabus.md');
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    els.syllabusInput.value = await res.text();
    setStatus('Sample course loaded — press "Run pipeline".', 'done');
  } catch (err) {
    setStatus(`Could not load sample syllabus (data/sample-syllabus.md): ${err.message}`, 'error');
  }
}

/* ---------------- File upload (REQ-1.3) ---------------- */

const MAX_UPLOAD_BYTES = 1024 * 1024; // 1 MB

function handleFileUpload(file) {
  if (!file) return;
  const ext = file.name.includes('.') ? file.name.split('.').pop().toLowerCase() : '';
  if (ext !== 'txt' && ext !== 'md') {
    setStatus(`Rejected "${file.name}": only .txt / .md files are accepted. Nothing was loaded.`, 'error');
    return;
  }
  if (file.size > MAX_UPLOAD_BYTES) {
    setStatus(`Rejected "${file.name}": file is larger than 1 MB. Nothing was loaded.`, 'error');
    return;
  }
  const reader = new FileReader();
  reader.onload = () => {
    els.syllabusInput.value = String(reader.result);
    setStatus(`Loaded ${file.name} into the syllabus box.`, 'done');
  };
  reader.onerror = () => setStatus(`Could not read ${file.name}.`, 'error');
  reader.readAsText(file);
}

/* ---------------- Export / Import / Reset ---------------- */

function doExport() {
  try {
    exportJSON(state);
    setStatus('Exported current state as JSON.', 'done');
  } catch (err) {
    setStatus(`Export failed: ${err.message}`, 'error');
  }
}

function doImport() {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = '.json,application/json';
  input.onchange = async () => {
    const file = input.files?.[0];
    if (!file) return;
    try {
      const imported = await importJSON(file);
      state.graph = imported.graph;
      state.quiz = imported.quiz || null;
      state.plan = imported.plan || null;
      state.mastery = imported.mastery || {};
      state.selectedNode = null;
      state.answered = {};
      renderAll();
      panZoom?.reset();
      setStatus(`Imported ${file.name}.`, 'done');
      persist();
    } catch (err) {
      setStatus(`Import rejected: ${err.message}`, 'error');
    }
  };
  input.click();
}

function doReset() {
  if (!window.confirm('Reset GraphTutor? This clears the graph, quiz, plan and saved state.')) return;
  clear();
  state.graph = null;
  state.quiz = null;
  state.plan = null;
  state.mastery = {};
  state.selectedNode = null;
  state.answered = {};
  state.log = [];
  els.syllabusInput.value = '';
  renderLog();
  renderAll();
  setStatus('Reset complete.', 'done');
  persist();
}

/* ---------------- Wiring ---------------- */

function wireUI() {
  els.modeDemo.addEventListener('click', () => setMode('demo'));
  els.modeLive.addEventListener('click', () => setMode('live'));

  els.btnApiKey.addEventListener('click', () => {
    els.apiKeyInput.focus();
    els.apiKeyInput.select();
  });
  els.apiKeyInput.addEventListener('input', () => {
    state.apiKey = els.apiKeyInput.value;
    persist();
  });
  els.endpointInput.addEventListener('input', () => {
    state.endpoint = els.endpointInput.value;
    persist();
  });
  els.modelInput.addEventListener('input', () => {
    state.model = els.modelInput.value;
    persist();
  });

  els.btnExport.addEventListener('click', doExport);
  els.btnImport.addEventListener('click', doImport);
  els.btnReset.addEventListener('click', doReset);

  els.btnSample.addEventListener('click', loadSampleCourse);
  els.fileUpload.addEventListener('change', (ev) => {
    handleFileUpload(ev.target.files?.[0]);
    ev.target.value = '';
  });
  els.btnRun.addEventListener('click', runPipelineFromUI);
  els.btnClearInput.addEventListener('click', () => {
    els.syllabusInput.value = '';
    setStatus('Input cleared.', 'done');
  });
  els.btnRetry.addEventListener('click', () => { void runPipelineFromUI(); });
  els.btnRunDemo.addEventListener('click', () => {
    setMode('demo');
    void runPipelineFromUI();
  });

  els.layerFilters.addEventListener('change', renderAll);
  els.btnZoomIn.addEventListener('click', () => panZoom?.zoomBy(1.25));
  els.btnZoomOut.addEventListener('click', () => panZoom?.zoomBy(0.8));
  els.btnZoomReset.addEventListener('click', () => panZoom?.reset());

  els.tabNode.addEventListener('click', () => switchTab('node'));
  els.tabQuiz.addEventListener('click', () => switchTab('quiz'));
  els.tabPlan.addEventListener('click', () => switchTab('plan'));

  els.btnClearLog.addEventListener('click', () => {
    state.log = [];
    renderLog();
    persist();
  });

  // Mastery changes from quiz answers persist immediately.
  state.onMasteryChange = () => {
    renderAll();
    persist();
  };
  // Quiz end screens ("Generate study plan") re-run the Planner.
  state.onGeneratePlan = () => { void regeneratePlan(); };
}

/* ---------------- Init ---------------- */

function restoreSavedState(saved) {
  if (!saved) return;
  state.mode = saved.mode === 'live' ? 'live' : 'demo';
  state.apiKey = saved.apiKey || '';
  state.endpoint = saved.endpoint || DEFAULT_ENDPOINT;
  state.model = saved.model || DEFAULT_MODEL;
  state.graph = saved.graph || null;
  state.quiz = saved.quiz || null;
  state.plan = saved.plan || null;
  state.mastery = saved.mastery || {};
  state.answered = saved.answered || {};
  state.log = Array.isArray(saved.log) ? saved.log : [];
  els.apiKeyInput.value = state.apiKey;
  els.modeDemo.classList.toggle('active', state.mode === 'demo');
  els.modeLive.classList.toggle('active', state.mode === 'live');
  const live = state.mode === 'live';
  els.apiKeyInput.disabled = !live;
  els.endpointInput.disabled = !live;
  els.modelInput.disabled = !live;
}

function init() {
  panZoom = attachPanZoom(els.svg);
  restoreSavedState(load());
  els.endpointInput.value = state.endpoint;
  els.modelInput.value = state.model;
  wireUI();
  renderLog();
  renderAll();
  setStatus(state.graph
    ? 'Restored saved session.'
    : 'Idle — load a course and run the pipeline.');
}

init();
