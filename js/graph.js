/**
 * graph.js — hand-rolled SVG knowledge graph renderer. No graph library.
 *
 * Layout: one column per layer (1–6), nodes stacked vertically inside
 * their layer column, "contains" edges drawn parent → child.
 * Interactions: node click → onSelect(node); wheel zoom; drag pan.
 * Mastery: the whole node fill is color-coded by mastery (5 buckets,
 * design.md: 0 grey, 1–39 red, 40–69 amber, 70–99 light green,
 * 100 green); a legend in #graph-container explains the colors.
 * Pan/zoom: attachPanZoom() exposes fit()/reset()/zoomBy()/destroy();
 * reset() fits the whole graph in view (REQ-4.5); scale floor is 0.05
 * so the 235-node demo graph can actually fit.
 */

const NODE_W = 150;
const NODE_H = 34;
const COL_GAP = 70;
const ROW_GAP = 12;
const COL_X0 = 20;
const ROW_Y0 = 20;

const MIN_SCALE = 0.05; // fit() must reach ~0.1 for the 235-node demo graph (REQ-4.5)
const MAX_SCALE = 3;

/**
 * Node fill color for a 0–100 mastery score (5 buckets, design.md).
 * 0 / not started: grey; 1–39: red; 40–69: amber; 70–99: light green;
 * 100: green.
 */
export function masteryFill(mastery) {
  const m = typeof mastery === 'number' ? mastery : 0;
  if (m <= 0) return '#9aa0a6';
  if (m < 40) return '#d93025';
  if (m < 70) return '#f9ab00';
  if (m < 100) return '#81c995';
  return '#188038';
}

/** Mastery bucket for a 0–100 score. */
export function masteryClass(mastery) {
  const m = typeof mastery === 'number' ? mastery : 0;
  if (m < 40) return 'mastery-low';
  if (m <= 70) return 'mastery-mid';
  return 'mastery-high';
}

/** Compute x/y positions: one column per layer, stacked by input order. */
export function layoutPositions(graph) {
  const positions = new Map();
  const byLayer = new Map();
  for (const node of graph.nodes || []) {
    const layer = node.layer || 4;
    if (!byLayer.has(layer)) byLayer.set(layer, []);
    byLayer.get(layer).push(node);
  }
  for (const [layer, nodes] of byLayer) {
    const x = COL_X0 + (layer - 1) * (NODE_W + COL_GAP);
    nodes.forEach((node, i) => {
      positions.set(node.id, { x, y: ROW_Y0 + i * (NODE_H + ROW_GAP) });
    });
  }
  return positions;
}

/**
 * Render the graph into an <svg> element.
 *
 * @param {SVGSVGElement} svgEl   The <svg id="graph-svg"> element.
 * @param {object} graph          Canonical Graph JSON.
 * @param {object} opts
 * @param {Function} opts.onSelect   (node) => void, on node click.
 * @param {Set<number>} [opts.visibleLayers] Layers to show (default: all 1–6).
 * @param {object} [opts.mastery]  Map of nodeId -> mastery score (overrides node.mastery).
 * @param {string} [opts.selectedId] Id of the currently selected node.
 */
export function renderGraph(svgEl, graph, { onSelect, visibleLayers, mastery, selectedId } = {}) {
  const viewport = svgEl.querySelector('#graph-viewport');
  if (!viewport) throw new Error('renderGraph: svg element needs a #graph-viewport <g>.');
  viewport.innerHTML = '';

  const show = visibleLayers || new Set([1, 2, 3, 4, 5, 6]);
  const nodes = (graph.nodes || []).filter((n) => show.has(n.layer || 4));
  const shownIds = new Set(nodes.map((n) => n.id));
  const edges = (graph.edges || []).filter((e) => shownIds.has(e.from) && shownIds.has(e.to));
  const positions = layoutPositions({ nodes });
  const nodeById = new Map(nodes.map((n) => [n.id, n]));

  const svgNS = 'http://www.w3.org/2000/svg';
  const el = (tag, attrs = {}) => {
    const node = document.createElementNS(svgNS, tag);
    for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
    return node;
  };

  // Edges first (under nodes).
  for (const e of edges) {
    const a = positions.get(e.from);
    const b = positions.get(e.to);
    if (!a || !b) continue;
    const line = el('line', {
      x1: a.x + NODE_W, y1: a.y + NODE_H / 2,
      x2: b.x, y2: b.y + NODE_H / 2,
      class: `graph-edge ${e.type}`,
    });
    viewport.appendChild(line);
  }

  // Nodes.
  for (const node of nodes) {
    const pos = positions.get(node.id);
    // Whole-node fill by mastery (design.md); dark fills (red, deep
    // green) get white label text so the label stays readable.
    const m = mastery?.[node.id] ?? node.mastery ?? 0;
    const darkFill = (m > 0 && m < 40) || m >= 100;
    const g = el('g', {
      class: `graph-node${node.id === selectedId ? ' selected' : ''}${darkFill ? ' on-dark' : ''}`,
      transform: `translate(${pos.x}, ${pos.y})`,
    });
    const rect = el('rect', {
      width: NODE_W, height: NODE_H, rx: 6,
      fill: masteryFill(m),
    });
    g.appendChild(rect);

    const label = el('text', { x: 8, y: 14 });
    label.textContent = truncate(node.label || node.id, 16);
    g.appendChild(label);

    const layerTag = el('text', { x: 8, y: 28, class: 'node-layer' });
    layerTag.textContent = `L${node.layer} · ${node.type || ''}`;
    g.appendChild(layerTag);

    const title = el('title');
    title.textContent = `${node.label || node.id} (L${node.layer}, ${node.type || 'concept'}) — Mastery: ${m}%`;
    g.appendChild(title);

    g.addEventListener('click', (ev) => {
      ev.stopPropagation();
      onSelect?.(nodeById.get(node.id));
    });
    viewport.appendChild(g);
  }

  // Size the SVG content box so pan/zoom has room.
  const maxX = Math.max(...[...positions.values()].map((p) => p.x), 0) + NODE_W + 40;
  const maxY = Math.max(...[...positions.values()].map((p) => p.y), 0) + NODE_H + 40;
  svgEl.setAttribute('data-content-width', String(maxX));
  svgEl.setAttribute('data-content-height', String(maxY));

  renderLegend(svgEl);

  return { positions, nodeCount: nodes.length, edgeCount: edges.length };
}

/** Legend entries (REQ-4.6); fills come from masteryFill so the legend
 *  can never drift from the node colors. */
const LEGEND_ITEMS = [
  { label: 'Not started 0%', fill: masteryFill(0) },
  { label: 'Weak 1–39%', fill: masteryFill(20) },
  { label: 'In progress 40–69%', fill: masteryFill(50) },
  { label: 'Good 70–99%', fill: masteryFill(85) },
  { label: 'Mastered 100%', fill: masteryFill(100) },
];

/**
 * Create (once) or refresh the mastery legend inside #graph-container.
 * The legend is display-only (pointer-events:none in CSS) so it never
 * blocks node clicks or drag-pan.
 */
function renderLegend(svgEl) {
  const container = svgEl.closest('#graph-container') || svgEl.parentElement;
  if (!container) return;
  let legend = container.querySelector('#graph-legend');
  if (!legend) {
    legend = document.createElement('div');
    legend.id = 'graph-legend';
    container.appendChild(legend);
  }
  legend.innerHTML = '';
  const title = document.createElement('span');
  title.className = 'legend-title';
  title.textContent = 'Mastery';
  legend.appendChild(title);
  for (const item of LEGEND_ITEMS) {
    const entry = document.createElement('span');
    entry.className = 'legend-item';
    const swatch = document.createElement('span');
    swatch.className = 'legend-swatch';
    swatch.style.backgroundColor = item.fill;
    entry.appendChild(swatch);
    entry.appendChild(document.createTextNode(item.label));
    legend.appendChild(entry);
  }
}

function truncate(text, max) {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

/* ---------------- Pan & zoom (fully implemented) ---------------- */

/**
 * Attach wheel zoom + drag pan to an SVG whose content lives in
 * #graph-viewport. Returns a handle with fit(), reset(), zoomBy()
 * and destroy(). reset() performs a fit (REQ-4.5: the whole graph
 * fits in view on first render), so callers that reset after a
 * pipeline run or import get a fitted view.
 *
 * @param {SVGSVGElement} svgEl
 * @returns {{ fit: Function, reset: Function, zoomBy: Function, destroy: Function }}
 */
export function attachPanZoom(svgEl) {
  const viewport = svgEl.querySelector('#graph-viewport');
  if (!viewport) throw new Error('attachPanZoom: svg element needs a #graph-viewport <g>.');

  let scale = 1;
  let tx = 0;
  let ty = 0;
  let dragging = false;
  let dragMoved = false;
  let downX = 0;
  let downY = 0;
  let lastX = 0;
  let lastY = 0;

  const apply = () => {
    viewport.setAttribute('transform', `translate(${tx}, ${ty}) scale(${scale})`);
  };

  /** Scale the whole content box (from renderGraph's data-content-*
   *  attributes) to fit the SVG viewport, centered. Never zooms in
   *  past 1:1; falls back to identity when there is no content yet
   *  or the element has no size. */
  const fit = () => {
    const cw = parseFloat(svgEl.getAttribute('data-content-width')) || 0;
    const ch = parseFloat(svgEl.getAttribute('data-content-height')) || 0;
    const vw = svgEl.clientWidth;
    const vh = svgEl.clientHeight;
    if (!cw || !ch || !vw || !vh) {
      scale = 1;
      tx = 0;
      ty = 0;
      apply();
      return;
    }
    scale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, Math.min(vw / cw, vh / ch, 1)));
    tx = (vw - cw * scale) / 2;
    ty = (vh - ch * scale) / 2;
    apply();
  };

  const onWheel = (ev) => {
    ev.preventDefault();
    const rect = svgEl.getBoundingClientRect();
    const mx = ev.clientX - rect.left;
    const my = ev.clientY - rect.top;
    const factor = ev.deltaY < 0 ? 1.15 : 1 / 1.15;
    const next = Math.min(MAX_SCALE, Math.max(MIN_SCALE, scale * factor));
    // Zoom around the cursor: keep the point under the cursor fixed.
    tx = mx - (mx - tx) * (next / scale);
    ty = my - (my - ty) * (next / scale);
    scale = next;
    apply();
  };

  const onPointerDown = (ev) => {
    // Only capture the pointer for background presses. Capturing on a
    // node press retargets pointerup/mouseup/click to the <svg>, so the
    // node's click handler never fires and the node can't be selected.
    const onNode = ev.target?.closest?.('.graph-node');
    dragging = true;
    dragMoved = false;
    downX = ev.clientX;
    downY = ev.clientY;
    lastX = ev.clientX;
    lastY = ev.clientY;
    svgEl.classList.add('dragging');
    if (!onNode) svgEl.setPointerCapture(ev.pointerId);
  };

  const onPointerMove = (ev) => {
    if (!dragging) return;
    if (Math.abs(ev.clientX - downX) + Math.abs(ev.clientY - downY) > 5) dragMoved = true;
    tx += ev.clientX - lastX;
    ty += ev.clientY - lastY;
    lastX = ev.clientX;
    lastY = ev.clientY;
    apply();
  };

  const onPointerUp = () => {
    // A drag that started on a node must not select it on release:
    // swallow the click that follows a real drag (capture phase, so
    // it runs before the node's own click handler).
    if (dragging && dragMoved) {
      svgEl.addEventListener('click', (e) => e.stopPropagation(), { capture: true, once: true });
    }
    dragging = false;
    svgEl.classList.remove('dragging');
  };

  svgEl.addEventListener('wheel', onWheel, { passive: false });
  svgEl.addEventListener('pointerdown', onPointerDown);
  svgEl.addEventListener('pointermove', onPointerMove);
  svgEl.addEventListener('pointerup', onPointerUp);
  svgEl.addEventListener('pointercancel', onPointerUp);

  // Fit whatever content is already rendered (no-op identity when
  // no graph has been rendered yet).
  fit();

  return {
    fit,
    reset() {
      fit();
    },
    zoomBy(factor) {
      scale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, scale * factor));
      apply();
    },
    destroy() {
      svgEl.removeEventListener('wheel', onWheel);
      svgEl.removeEventListener('pointerdown', onPointerDown);
      svgEl.removeEventListener('pointermove', onPointerMove);
      svgEl.removeEventListener('pointerup', onPointerUp);
      svgEl.removeEventListener('pointercancel', onPointerUp);
    },
  };
}
