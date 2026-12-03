/**
 * plan.js — study plan panel rendering.
 *
 * Renders the Planner Agent's Plan JSON as an ordered list of sessions.
 * Re-ordering by prerequisite/mastery lives in js/agents/planner.js
 * (orderPlan); this module only renders what it is given.
 *
 * opts (all optional):
 *   onSelectNode(nodeId) — click a session title to highlight its node
 *                           in the graph;
 *   onQuizNode(nodeId)   — "Quiz this node" button per session;
 *   onRegenerate()       — "Regenerate plan" button.
 * renderPlan(panelEl, plan) keeps working when opts is omitted: the
 * plan renders without the interactive buttons.
 */

/**
 * Render the study plan into a panel element.
 *
 * @param {HTMLElement} panelEl  The #tab-plan-panel element.
 * @param {object|null} plan     Plan JSON (version 1) or null.
 * @param {object} [opts]        Optional callbacks (see header comment).
 */
export function renderPlan(panelEl, plan, opts = {}) {
  panelEl.innerHTML = '';

  if (!plan || !Array.isArray(plan.sessions) || plan.sessions.length === 0) {
    const hint = document.createElement('p');
    hint.className = 'hint';
    hint.textContent = 'No study plan yet. Run the pipeline, then answer quiz questions to personalize it.';
    panelEl.appendChild(hint);
    if (typeof opts.onRegenerate === 'function') {
      panelEl.appendChild(regenerateButton(opts.onRegenerate));
    }
    return;
  }

  const sessions = [...plan.sessions].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  const totalMinutes = sessions.reduce((sum, s) => sum + (Number(s.minutes) || 0), 0);

  // Header line at the TOP (REQ-6.4): session count + total minutes.
  const header = document.createElement('p');
  header.className = 'plan-header';
  header.textContent = `${sessions.length} session${sessions.length === 1 ? '' : 's'} · ${totalMinutes} minutes total`;
  panelEl.appendChild(header);

  if (plan.summary) {
    const summary = document.createElement('p');
    summary.className = 'plan-summary';
    summary.textContent = plan.summary;
    panelEl.appendChild(summary);
  }

  if (typeof opts.onRegenerate === 'function') {
    panelEl.appendChild(regenerateButton(opts.onRegenerate));
  }

  for (const s of sessions) {
    const card = document.createElement('article');
    card.className = 'plan-session';

    const title = document.createElement('h3');
    if (typeof opts.onSelectNode === 'function') {
      const link = document.createElement('button');
      link.type = 'button';
      link.className = 'plan-title-btn';
      link.textContent = `${s.order}. ${s.title}`;
      link.title = 'Show this node in the graph';
      link.addEventListener('click', () => opts.onSelectNode(s.nodeId));
      title.appendChild(link);
    } else {
      title.textContent = `${s.order}. ${s.title}`;
    }
    card.appendChild(title);

    const meta = document.createElement('p');
    meta.className = 'node-meta';
    meta.textContent = `${s.minutes} min · node ${s.nodeId}`;
    card.appendChild(meta);

    if (s.reason) {
      const reason = document.createElement('p');
      reason.className = 'reason';
      reason.textContent = s.reason;
      card.appendChild(reason);
    }

    if (Array.isArray(s.tasks) && s.tasks.length) {
      const ul = document.createElement('ul');
      for (const t of s.tasks) {
        const li = document.createElement('li');
        li.textContent = t;
        ul.appendChild(li);
      }
      card.appendChild(ul);
    }

    if (typeof opts.onQuizNode === 'function') {
      const quizBtn = document.createElement('button');
      quizBtn.type = 'button';
      quizBtn.className = 'btn btn-secondary';
      quizBtn.textContent = 'Quiz this node';
      quizBtn.addEventListener('click', () => opts.onQuizNode(s.nodeId));
      card.appendChild(quizBtn);
    }

    panelEl.appendChild(card);
  }
}

function regenerateButton(onRegenerate) {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'btn btn-secondary';
  btn.textContent = 'Regenerate plan';
  btn.addEventListener('click', () => onRegenerate());
  return btn;
}
