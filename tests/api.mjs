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
