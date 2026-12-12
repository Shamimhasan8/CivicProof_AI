import assert from 'node:assert/strict';import fs from 'node:fs';import ts from 'typescript';import {pathToFileURL} from 'node:url';
const source=fs.readFileSync('app/api/evidence/route.ts','utf8').replace('@/lib/civic/engine.mjs',pathToFileURL(process.cwd()+'/lib/civic/engine.mjs').href);
const code=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext}}).outputText;
const {GET,POST}=await import('data:text/javascript;base64,'+Buffer.from(code).toString('base64'));
const get=await GET();assert.equal(get.status,200);const registry=await get.json();assert.ok(registry.rules.length>=16,'rule registry must not shrink');assert.ok(new Set(registry.rules.map(r=>r.id)).size===registry.rules.length,'rule ids must be unique');assert.equal(registry.model,'none');
for(const [name,body,status] of [['unknown request',{action:'check',query:'A bank statement'},200],['empty query',{action:'check',query:''},400],['wrong action',{action:'approve',query:'test'},400],['oversized query',{action:'check',query:'x'.repeat(2001)},400],['oversized body',{action:'check',query:'x'.repeat(13000)},413],['requirements',{action:'requirements',context:{age:'28',lost:true}},200]]){const r=await POST(new Request('https://civicproof.test/api/evidence',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}));assert.equal(r.status,status,name);if(name==='unknown request')assert.equal((await r.json()).status,'Needs official clarification');console.log('PASS API:',name)}
const malformed=await POST(new Request('https://civicproof.test/api/evidence',{method:'POST',body:'{'}));assert.equal(malformed.status,400);console.log('API validation passed.');

// Assistant route: offline mode (AI_ENABLED=false) keeps every test deterministic.
process.env.AI_ENABLED='false';
const aSource=fs.readFileSync('app/api/assistant/route.ts','utf8')
 .replace('@/lib/civic/ai/generate.mjs',pathToFileURL(process.cwd()+'/lib/civic/ai/generate.mjs').href)
 .replace('@/lib/civic/ai/provider.mjs',pathToFileURL(process.cwd()+'/lib/civic/ai/provider.mjs').href)
 .replace('@/lib/civic/ai/limits.mjs',pathToFileURL(process.cwd()+'/lib/civic/ai/limits.mjs').href);
const aCode=ts.transpileModule(aSource,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext}}).outputText;
const A=await import('data:text/javascript;base64,'+Buffer.from(aCode).toString('base64'));
const aGet=await A.GET();assert.equal(aGet.status,200);const aStatus=await aGet.json();
assert.equal(aStatus.ai.state,'DISABLED');assert.equal(aStatus.ai.available,false);
assert.ok(aStatus.ai.reason.includes('AI_ENABLED'),'disabled reason recorded');
assert.ok(aStatus.privacy.includes('redacted'),'privacy statement present');
assert.ok(!JSON.stringify(aStatus).match(/sk-[a-zA-Z0-9]{10,}/),'no credential material in status');
for(const [name,body,status] of [
 ['assistant offline answer',{query:'হারানো পাসপোর্টের জন্য কী কাগজ লাগবে?'},200],
 ['assistant gated uncertain',{query:'A bank statement for my passport'},200],
 ['assistant missing query',{},400],
 ['assistant oversized body',{query:'x'.repeat(13000)},413],
]){const r=await A.POST(new Request('https://civicproof.test/api/assistant',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}));assert.equal(r.status,status,name);
 if(status===200){const result=await r.json();assert.ok(['offline','gated'].includes(result.mode),name+' mode labeled');
  if(name==='assistant offline answer'){assert.ok(result.evidence.length>0,'evidence attached');assert.ok(result.claims.every(c=>c.validation==='valid'),'claims validated');}
  if(name==='assistant gated uncertain'){assert.equal(result.gate,'uncertain-query','gate reason recorded');assert.equal(result.claims.length,0,'no claims without evidence');}}
 console.log('PASS API:',name);}
// Session rate limit: the 11th call with the same session id is refused.
let limited=false;
for(let i=0;i<12;i++){const r=await A.POST(new Request('https://civicproof.test/api/assistant',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({query:'হারানো পাসপোর্টের জন্য কী কাগজ লাগবে?',sessionId:'api-test-session'})}));if(r.status===429){limited=true;break;}}
assert.ok(limited,'session rate limit eventually refuses');console.log('PASS API: assistant rate limit');
delete process.env.AI_ENABLED;console.log('Assistant API validation passed.');

// ── Transcribe route (v2.6.1): explicit-enable gate + server-side validation ──
// The next/server shim lets the route module import without a Next.js server.
const nextShim = "data:text/javascript;base64," + Buffer.from(
  "class NextRequest extends Request {} const NextResponse = { json: (body, init) => Response.json(body, init) }; export { NextRequest, NextResponse };"
).toString("base64");
const tSource = fs.readFileSync('app/api/transcribe/route.ts','utf8')
  .replace("'next/server'", JSON.stringify(nextShim))
  .replace('@/lib/civic/ai/limits.mjs', pathToFileURL(process.cwd()+'/lib/civic/ai/limits.mjs').href)
  .replace('@/lib/civic/ai/provider.mjs', pathToFileURL(process.cwd()+'/lib/civic/ai/provider.mjs').href)
  .replace('@/lib/civic/voice/transcribe.mjs', pathToFileURL(process.cwd()+'/lib/civic/voice/transcribe.mjs').href);
const tCode = ts.transpileModule(tSource, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText;
const T = await import('data:text/javascript;base64,' + Buffer.from(tCode).toString('base64'));
const { resetLimitsForTest } = await import(pathToFileURL(process.cwd()+'/lib/civic/ai/limits.mjs').href);
function makeWav(durationSeconds){const sampleRate=8000,bits=16,channels=1,byteRate=sampleRate*channels*bits/8,dataBytes=Math.round(durationSeconds*byteRate);const buf=Buffer.alloc(44+dataBytes);buf.write('RIFF',0,'ascii');buf.writeUInt32LE(36+dataBytes,4);buf.write('WAVE',8,'ascii');buf.write('fmt ',12,'ascii');buf.writeUInt32LE(16,16);buf.writeUInt16LE(1,20);buf.writeUInt16LE(channels,22);buf.writeUInt32LE(sampleRate,24);buf.writeUInt32LE(byteRate,28);buf.writeUInt16LE(bits,32);buf.writeUInt16LE(channels,34);buf.write('data',36,'ascii');buf.writeUInt32LE(dataBytes,40);return buf;}
const tForm = (fields) => { const f = new FormData(); for (const [k,v] of Object.entries(fields)) f.append(k, v); return new Request('https://civicproof.test/api/transcribe', { method: 'POST', body: f }); };
const prevTrEnabled = process.env.AI_TRANSCRIPTION_ENABLED, prevTrProvider = process.env.AI_TRANSCRIPTION_PROVIDER, prevOpenaiKey = process.env.OPENAI_API_KEY;
resetLimitsForTest();
try {
  delete process.env.AI_TRANSCRIPTION_ENABLED;
  const gDisabled = await T.GET();
  const gDisabledBody = await gDisabled.json();
  assert.equal(gDisabled.status, 200); assert.equal(gDisabledBody.state, 'disabled'); assert.equal(gDisabledBody.enabled, false);
  assert.ok(gDisabledBody.reason.includes('AI_TRANSCRIPTION_ENABLED'), 'disabled reason names the gate'); console.log('PASS API: transcribe unset stays disabled (GET)');
  const pDisabled = await T.POST(tForm({ consent: 'true' }));
  assert.equal(pDisabled.status, 503, 'unset enable must never accept audio'); console.log('PASS API: transcribe unset refuses POST');

  process.env.AI_TRANSCRIPTION_ENABLED = 'true';
  process.env.AI_TRANSCRIPTION_PROVIDER = 'openai';
  delete process.env.OPENAI_API_KEY;
  const pNoCreds = await T.POST(tForm({ consent: 'true' }));
  assert.equal(pNoCreds.status, 503, 'enabled without credentials is still unavailable'); console.log('PASS API: transcribe enabled-without-credentials refuses');
  const gNoCreds = await T.GET(); const gNoCredsBody = await gNoCreds.json();
  assert.equal(gNoCredsBody.state, 'not-configured'); assert.equal(gNoCredsBody.enabled, true);
  assert.deepEqual(gNoCredsBody.languages.verified, [], 'no language claimed verified without a benchmark');
  assert.ok(gNoCredsBody.languages.supported.includes('bn'), 'supported languages stay documented'); console.log('PASS API: transcribe language honesty (supported differs from verified)');

  process.env.OPENAI_API_KEY = 'sk-dummy-for-validation-only';
  const wavBlob = (seconds) => new Blob([makeWav(seconds)], { type: 'audio/wav' });
  const pNoConsent = await T.POST(tForm({ audio: wavBlob(1) }));
  assert.equal(pNoConsent.status, 403, 'consent is enforced server-side'); console.log('PASS API: transcribe consent enforced');
  const pNoAudio = await T.POST(tForm({ consent: 'true' }));
  assert.equal(pNoAudio.status, 400, 'audio required'); console.log('PASS API: transcribe audio required');
  const pDeclaredTooLong = await T.POST(tForm({ consent: 'true', audio: wavBlob(2), durationMs: '60000' }));
  assert.equal(pDeclaredTooLong.status, 413, 'declared duration over the bound is refused'); console.log('PASS API: transcribe declared duration bounded');
  const pActualTooLong = await T.POST(tForm({ consent: 'true', audio: wavBlob(31), durationMs: '5000' }));
  assert.equal(pActualTooLong.status, 413, 'a 31s WAV measured from the RIFF header is refused regardless of the declared duration'); console.log('PASS API: transcribe actual WAV duration enforced');
  const pBadMime = await T.POST(tForm({ consent: 'true', audio: new Blob([Buffer.concat([Buffer.from([0xff, 0xe0]), Buffer.alloc(120, 0x11)])], { type: 'audio/wav' }), durationMs: '1000' }));
  assert.equal(pBadMime.status, 400, 'declared MIME must match the container signature'); console.log('PASS API: transcribe MIME-signature mismatch rejected');
} finally {
  if (prevTrEnabled === undefined) delete process.env.AI_TRANSCRIPTION_ENABLED; else process.env.AI_TRANSCRIPTION_ENABLED = prevTrEnabled;
  if (prevTrProvider === undefined) delete process.env.AI_TRANSCRIPTION_PROVIDER; else process.env.AI_TRANSCRIPTION_PROVIDER = prevTrProvider;
  if (prevOpenaiKey === undefined) delete process.env.OPENAI_API_KEY; else process.env.OPENAI_API_KEY = prevOpenaiKey;
  resetLimitsForTest();
}
console.log('Transcribe API validation passed.');
