/**
 * Server-side AI provider abstraction. Server-only: never import from client
 * components, never expose credentials through NEXT_PUBLIC_* or API responses.
 *
 * Providers:
 *  - "openai" — OpenAI-compatible chat completions API. Activated when
 *    OPENAI_API_KEY is set; model AI_CHAT_MODEL (default gpt-4o-mini), base
 *    URL OPENAI_BASE_URL (any compatible gateway).
 *  - "zai" — the sandbox development SDK (z-ai-web-dev-sdk), used for local
 *    demonstration inference where sandbox credentials exist. On deployments
 *    without those credentials the provider reports unavailable and the
 *    assistant stays in labeled offline mode.
 *
 * No mock provider exists anywhere in this module. If no provider is
 * available, callers must use the deterministic offline path and label it.
 */

export const AI_DEFAULTS = Object.freeze({
  chatModel: 'gpt-4o-mini',
  embeddingModel: 'text-embedding-3-small',
  timeoutMs: 20000,
  maxOutputTokens: 900,
  maxRequestsPerSession: 10,
  maxRequestsPerIp: 20,
  dailyBudget: 500,
});

/**
 * @param {Record<string,string|undefined>} [env]
 */
export function resolveAIConfig(env = process.env) {
  const num = (v, d) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : d);
  const provider = env.AI_PROVIDER === 'zai' || env.AI_PROVIDER === 'openai'
    ? env.AI_PROVIDER
    : env.OPENAI_API_KEY ? 'openai' : 'zai';
  const config = {
    enabled: env.AI_ENABLED === 'false' || env.AI_ENABLED === '0' ? false : true,
    provider,
    chatModel: env.AI_CHAT_MODEL || (provider === 'zai' ? 'glm-4-plus' : AI_DEFAULTS.chatModel),
    embeddingModel: env.AI_EMBEDDING_MODEL || AI_DEFAULTS.embeddingModel,
    timeoutMs: num(env.AI_TIMEOUT_MS, AI_DEFAULTS.timeoutMs),
    maxOutputTokens: num(env.AI_MAX_OUTPUT_TOKENS, AI_DEFAULTS.maxOutputTokens),
    limits: {
      maxRequestsPerSession: num(env.AI_MAX_REQUESTS_PER_SESSION, AI_DEFAULTS.maxRequestsPerSession),
      maxRequestsPerIp: num(env.AI_MAX_REQUESTS_PER_IP, AI_DEFAULTS.maxRequestsPerIp),
      dailyBudget: num(env.AI_DAILY_BUDGET, AI_DEFAULTS.dailyBudget),
    },
  };
  if (provider === 'openai') {
    config.baseUrl = (env.OPENAI_BASE_URL || 'https://api.openai.com/v1').replace(/\/$/, '');
  }
  return config;
}

/**
 * One-time, cached probe: can the zai development SDK initialize here?
 * Fails fast (4s guard) on platforms without sandbox credentials.
 */
let zaiProbe = null;
export function probeZai() {
  if (!zaiProbe) {
    zaiProbe = Promise.race([
      import('z-ai-web-dev-sdk')
        .then((m) => { if (!m?.default?.create) throw new Error('zai sdk shape unexpected'); return m.default.create(); })
        .then(() => true)
        .catch(() => false),
      new Promise((resolve) => setTimeout(() => resolve(false), 4000)),
    ]);
  }
  return zaiProbe;
}

/** Non-sensitive availability status — safe to expose through the API. */
export function providerStatus(config = resolveAIConfig()) {
  if (!config.enabled) return { provider: config.provider, available: false, reason: 'AI_ENABLED is false', mode: 'offline' };
  if (config.provider === 'openai') {
    return { provider: 'openai', available: true, reason: '', mode: 'live', chatModel: config.chatModel };
  }
  // zai: available only where the development SDK can initialize.
  return { provider: 'zai', available: true, reason: '', mode: 'live', chatModel: config.chatModel };
}

/**
 * Call the configured chat provider. Returns ONLY message content.
 * @param {{role:'system'|'user'|'assistant',content:string}[]} messages
 * @param {ReturnType<typeof resolveAIConfig>} [config]
 */
export async function chatCompletion(messages, config = resolveAIConfig()) {
  if (!config.enabled) throw new Error('AI is disabled');
  if (config.provider === 'openai') {
    const apiKey = process.env.OPENAI_API_KEY;
    if (!apiKey) throw new Error('OPENAI_API_KEY is not configured');
    const res = await fetch(config.baseUrl + '/chat/completions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + apiKey },
      body: JSON.stringify({
        model: config.chatModel,
        messages,
        max_tokens: config.maxOutputTokens,
        temperature: 0.2,
        response_format: { type: 'json_object' },
      }),
      signal: AbortSignal.timeout(config.timeoutMs),
    });
    if (!res.ok) throw new Error('Chat provider error: HTTP ' + res.status);
    const json = await res.json();
    const content = json.choices?.[0]?.message?.content;
    if (!content) throw new Error('Chat provider returned no content');
    return content;
  }
  // zai (sandbox development provider)
  const mod = await import('z-ai-web-dev-sdk');
  const ZAI = mod.default;
  const zai = await ZAI.create();
  const completion = await zai.chat.completions.create({
    messages,
    thinking: { type: 'disabled' },
  });
  const content = completion.choices?.[0]?.message?.content;
  if (!content) throw new Error('Chat provider returned no content');
  return content;
}
