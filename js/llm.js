/**
 * llm.js — OpenAI-compatible chat client.
 *
 * Used by the agents to call an OpenAI-compatible /chat/completions
 * endpoint (default: DeepSeek). The API key is sent ONLY to the configured
 * endpoint, never anywhere else.
 */

export const DEFAULT_ENDPOINT = 'https://api.deepseek.com';
export const DEFAULT_MODEL = 'deepseek-chat';

const MAX_RETRIES = 2; // total attempts = 1 + 2 retries
const RETRY_BASE_MS = 1000; // exponential backoff: 1s, 2s

/** Typed errors so the orchestrator can show the right recovery hint. */
export class LLMError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'LLMError';
    this.code = code; // 'MissingKey' | 'BadKey' | 'NetworkError' | 'InvalidJSON' | 'ServerError'
  }
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Call the chat API and return the parsed JSON object from the response.
 *
 * @param {object} opts
 * @param {string} opts.endpoint  Base URL, e.g. 'https://api.deepseek.com'
 * @param {string} opts.apiKey   Bearer key (required)
 * @param {string} [opts.model]  Defaults to DEFAULT_MODEL
 * @param {string} opts.system   System prompt
 * @param {string} opts.user     User prompt (the payload to process)
 * @param {object} [opts.schema] Optional JSON-schema hint, embedded in the
 *   user message so the model returns the right shape.
 * @returns {Promise<object>} The parsed JSON object from the model.
 * @throws {LLMError} MissingKey | BadKey (401) | NetworkError | InvalidJSON | ServerError
 */
export async function chatJSON({ endpoint, apiKey, model, system, user, schema }) {
  if (!apiKey || !apiKey.trim()) {
    throw new LLMError('MissingKey', 'No API key set. Add your key in the left panel or switch to Demo Mode.');
  }
  const base = (endpoint || DEFAULT_ENDPOINT).replace(/\/+$/, '');
  const url = `${base}/chat/completions`;

  const userContent = schema
    ? `${user}\n\nRespond with strict JSON matching this shape:\n${JSON.stringify(schema, null, 2)}`
    : user;

  const body = {
    model: model || DEFAULT_MODEL,
    messages: [
      { role: 'system', content: system },
      { role: 'user', content: userContent },
    ],
    response_format: { type: 'json_object' },
    temperature: 0.2,
  };

  let lastError = null;
  for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify(body),
      });

      if (res.status === 401 || res.status === 403) {
        throw new LLMError('BadKey', `Authentication failed (HTTP ${res.status}). Check your API key.`);
      }
      if (!res.ok) {
        throw new LLMError('ServerError', `LLM endpoint returned HTTP ${res.status}.`);
      }

      const data = await res.json();
      const content = data?.choices?.[0]?.message?.content;
      if (typeof content !== 'string' || !content.trim()) {
        throw new LLMError('InvalidJSON', 'LLM returned an empty response.');
      }
      try {
        return JSON.parse(content);
      } catch {
        throw new LLMError('InvalidJSON', 'LLM response was not valid JSON.');
      }
    } catch (err) {
      if (err instanceof LLMError) {
        // Auth / parse errors are not transient: fail immediately.
        if (err.code === 'BadKey' || err.code === 'MissingKey' || err.code === 'InvalidJSON') throw err;
        lastError = err;
      } else {
        lastError = new LLMError('NetworkError', `Network error calling ${base}: ${err.message}`);
      }
      if (attempt < MAX_RETRIES) {
        await sleep(RETRY_BASE_MS * 2 ** attempt);
      }
    }
  }
  throw lastError;
}
