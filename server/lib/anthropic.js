/**
 * Minimal Claude (Anthropic API) client for the admin page's drafting buttons.
 * Key: ANTHROPIC_API_KEY (console.anthropic.com -> API keys). Optional.
 */
const { config } = require('../config');

const isConfigured = () => !!config.anthropicApiKey;

async function complete({ system, prompt, maxTokens = 1500, timeout = 90000 }) {
  if (!isConfigured()) {
    const e = new Error('ANTHROPIC_API_KEY is not set');
    e.code = 'NO_KEY';
    throw e;
  }
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeout);
  try {
    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'x-api-key': config.anthropicApiKey,
        'anthropic-version': '2023-06-01',
        'content-type': 'application/json'
      },
      body: JSON.stringify({
        model: config.anthropicModel,
        max_tokens: maxTokens,
        system,
        messages: [{ role: 'user', content: prompt }]
      }),
      signal: ctrl.signal
    });
    const json = await res.json().catch(() => null);
    if (!res.ok) {
      const msg = (json && json.error && json.error.message) || `HTTP ${res.status}`;
      throw new Error('Claude API: ' + msg);
    }
    const text = (json.content || []).filter((b) => b.type === 'text').map((b) => b.text).join('').trim();
    if (!text) throw new Error('Claude sent back an empty reply' + (json.stop_reason ? ` (${json.stop_reason})` : '') + '. Try again.');
    return text;
  } finally {
    clearTimeout(timer);
  }
}

module.exports = { complete, isConfigured };
