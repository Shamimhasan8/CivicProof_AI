import { answerQuery } from '@/lib/civic/ai/generate.mjs';
import { resolveAIConfig, providerStatus } from '@/lib/civic/ai/provider.mjs';
import { consumeAIRequest } from '@/lib/civic/ai/limits.mjs';

export async function GET() {
  const config = resolveAIConfig();
  const status = providerStatus(config);
  return Response.json({
    version: '0.2.0',
    assistant: 'CivicProof evidence-grounded assistant',
    ai: { enabled: config.enabled, provider: status.provider, mode: status.available ? 'live-capable' : 'offline', chatModel: status.chatModel, embeddings: 'not available in this environment (labeled local fallback active)' },
    limits: config.limits,
    privacy: 'Questions are redacted before any external inference; raw text and personal data are never logged or stored.',
    headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' },
  }, { headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } });
}

export async function POST(request: Request) {
  try {
    const size = Number(request.headers.get('content-length') || 0);
    if (size > 12000) return Response.json({ error: 'Request too large' }, { status: 413 });
    const raw = await request.text();
    if (raw.length > 12000) return Response.json({ error: 'Request too large' }, { status: 413 });
    const body = JSON.parse(raw);
    if (typeof body.query !== 'string' || !body.query.trim()) return Response.json({ error: 'A query is required' }, { status: 400 });
    const config = resolveAIConfig();
    const ip = (request.headers.get('x-forwarded-for') || '').split(',')[0].trim() || 'local';
    const gate = consumeAIRequest({ sessionId: typeof body.sessionId === 'string' ? body.sessionId.slice(0, 64) : undefined, ip, limits: config.limits });
    if (!gate.allowed) return Response.json({ error: 'Rate limit reached (' + gate.reason + '). Try again later.' }, { status: 429 });
    const result = await answerQuery(body.query, body.context && typeof body.context === 'object' ? body.context : {});
    return Response.json(result, { headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } });
  } catch {
    return Response.json({ error: 'Invalid request. Use structured questions only.' }, { status: 400 });
  }
}
