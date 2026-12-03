/**
 * orchestrator.js — Orchestrator Agent.
 *
 * Runs the 5-agent pipeline as an async state machine:
 *   idle → extracting → building → quizzing → planning → done
 *                                              ↘ failed
 *
 * Every step is reported via onLog({ time, agent, message, status }).
 * In Demo Mode no agent is called: the pre-baked demo data files are
 * loaded instead, but the same per-agent log sequence runs and the
 * Graph Builder step still runs the real DAG validation over the demo
 * graph. On an agent failure the failing agent is retried up to 2 times
 * (3 attempts total) with exponential backoff (1 s, then 2 s); if it
 * still fails the pipeline is marked failed with a clear message and
 * the caller can offer Demo Mode as a fallback.
 */

import { run as extract } from './extractor.js';
import { run as buildGraph, validateDAG } from './graphBuilder.js';
import { run as generateQuiz } from './quizAgent.js';
import { run as planStudy } from './planner.js';
import { loadDemo } from '../demo.js';

export const PIPELINE_STATES = ['idle', 'extracting', 'building', 'quizzing', 'planning', 'done', 'failed'];

/**
 * Run the full pipeline.
 *
 * @param {string} input  Raw syllabus text (Live Mode) or '' (Demo Mode).
 * @param {object} opts
 * @param {'demo'|'live'} opts.mode
 * @param {object} opts.llm        LLM client ({ chatJSON }) — Live Mode only.
 * @param {Function} opts.onLog    (entry) => void; entry = { time, agent, message, status }.
 * @param {Function} [opts.onState] (state) => void; called on every transition.
 * @returns {Promise<{ graph, quiz, plan }>}
 * @throws {Error} On failure after 2 retries (3 attempts); error.message names the agent.
 */
export async function runPipeline(input, { mode, llm, onLog, onState }) {
  const log = (agent, message, status) => {
    onLog?.({ time: new Date().toISOString(), agent, message, status });
  };
  const setState = (s) => onState?.(s);
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  setState('extracting');

  // ---- Demo Mode: load pre-baked data, no LLM calls. The log sequence
  // mirrors a live run (start/done per agent, in order), and the
  // graphBuilder step runs the REAL DAG validation over the demo graph. ----
  if (mode === 'demo') {
    log('orchestrator', 'Demo Mode: loading pre-baked demo data.', 'start');
    try {
      setState('extracting');
      log('extractor', 'Demo: extracting concepts from the sample syllabus (pre-baked).', 'start');
      const demo = await loadDemo();
      log('extractor', `Demo: extracted ${demo.graph.nodes.length - 1} nodes from pre-baked data.`, 'done');

      setState('building');
      log('graphBuilder', 'Demo: validating the pre-baked graph as a DAG.', 'start');
      const check = validateDAG(demo.graph);
      if (!check.valid) {
        log('graphBuilder', `Demo: DAG validation failed — ${check.errors.join('; ')}`, 'error');
        throw new Error(`Demo graph failed DAG validation: ${check.errors.join('; ')}`);
      }
      log('graphBuilder', `Demo: graph validated — ${demo.graph.nodes.length} nodes, ${demo.graph.edges.length} edges, DAG OK.`, 'done');

      setState('quizzing');
      log('quizAgent', 'Demo: generating quiz questions (pre-baked).', 'start');
      log('quizAgent', `Demo: quiz loaded — ${demo.quiz.questions.length} questions.`, 'done');

      setState('planning');
      log('planner', 'Demo: generating a study plan (pre-baked).', 'start');
      log('planner', `Demo: study plan loaded — ${demo.plan.sessions.length} sessions.`, 'done');

      setState('done');
      log('orchestrator', 'Demo Mode: pipeline complete.', 'done');
      return demo;
    } catch (err) {
      log('orchestrator', `Demo Mode failed: ${err.message}`, 'error');
      setState('failed');
      throw new Error(`Demo Mode failed: ${err.message}`);
    }
  }

  // ---- Live Mode: run the agent chain, up to 2 retries per agent
  // (REQ-2.4: 3 attempts total, exponential backoff 1 s then 2 s, each
  // retry logged before it happens). ----
  const runWithRetry = async (agentName, fn) => {
    let lastError = null;
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        return await fn();
      } catch (err) {
        lastError = err;
        if (attempt < 3) {
          const waitMs = 1000 * 2 ** (attempt - 1); // 1 s, then 2 s
          log(
            agentName,
            `${agentName} failed (attempt ${attempt}/3): ${err.message}; retrying in ${waitMs / 1000}s.`,
            'retry',
          );
          await sleep(waitMs);
        }
      }
    }
    log(agentName, `${agentName} failed after 3 attempts: ${lastError.message}`, 'error');
    throw new Error(`${agentName} failed: ${lastError.message}`);
  };

  try {
    log('extractor', 'Extracting concepts and relations from syllabus.', 'start');
    const extracted = await runWithRetry('extractor', () => extract(input, llm));
    const truncNote = extracted?.truncated ? ' Syllabus was truncated to 12,000 characters.' : '';
    log('extractor', `Extracted ${extracted?.concepts?.length ?? 0} concepts.${truncNote}`, 'done');

    setState('building');
    log('graphBuilder', 'Building and validating the knowledge graph.', 'start');
    const graph = await runWithRetry('graphBuilder', () => buildGraph(extracted, llm));
    log('graphBuilder', `Graph built: ${graph?.nodes?.length ?? 0} nodes, ${graph?.edges?.length ?? 0} edges.`, 'done');

    setState('quizzing');
    log('quizAgent', 'Generating diagnostic quiz questions.', 'start');
    const quiz = await runWithRetry('quizAgent', () => generateQuiz(graph, llm));
    log('quizAgent', `Quiz generated: ${quiz?.questions?.length ?? 0} questions.`, 'done');

    setState('planning');
    log('planner', 'Generating a personalized study plan.', 'start');
    // Quiz has not been answered yet at pipeline time; planner starts from
    // zero mastery and the user re-plans after answering (see main.js).
    const plan = await runWithRetry('planner', () => planStudy(graph, {}, llm));
    log('planner', `Study plan generated: ${plan?.sessions?.length ?? 0} sessions.`, 'done');

    setState('done');
    log('orchestrator', 'Pipeline complete.', 'done');
    return { graph, quiz, plan };
  } catch (err) {
    setState('failed');
    log('orchestrator', `Pipeline failed: ${err.message} — try Demo Mode to see the full experience without an API key.`, 'error');
    throw err;
  }
}
