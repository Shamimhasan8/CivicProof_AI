/** Deterministic evidence engine. No legal decisions and no model inference. */
import { sources, directEvidence } from './evidence/registry.mjs';
import { computeContentHash } from './evidence/schema.mjs';

export { sources };
export const VERSION = '0.1.0';
export const RETRIEVED = '2026-11-15';
const R=(id,title,bn,passage,condition,doc,terms,source='SRC-01',clause='',exception='',evidenceIds=[],service='passport_reissue',language='bn',informational=false)=>({id,title,bn,passage,condition,doc,terms,source,clause,exception,evidenceIds,service,language,informational,version:'0.1',review:'Draft mapping · specialist review pending'});
export const rules = [
 R('R01','Printed online application','অনলাইন আবেদনপত্রের প্রিন্ট কপি','আবেদনকারী কর্তৃক অনলাইনে আবেদনকৃত (পিডিএফ) ফরম প্রিন্টেড কপি।','always','application',['application','printed form','আবেদন','ফরম'],'SRC-01','1','', ['EV-I01','EV-D01']),
 R('R02','Offline payment receipt','অফলাইন পেমেন্টের চালান রশিদ','পাসপোর্টের ফি জমা প্রদানের চালান রশিদ (অফলাইন পেমেন্টের ক্ষেত্রে)।','offline','receipt',['payment','receipt','চালান','রশিদ'],'SRC-01','2','', ['EV-I02','EV-D04']),
 R('R03','NID original and copy, over age 20','২০ বছরের ঊর্ধ্বে এনআইডির মূল ও কপি','জাতীয় পরিচয় পত্রের মূল ও ফটোকপি (২০ বছরের উর্ধ্বের নাগরিকদের জন্য)।','over20','nid',['nid','national id','brc','birth registration','পরিচয়','এনআইডি'],'SRC-01','4','Age boundary and other cases need the full applicable guidance.', ['EV-I03','EV-D02','EV-D03']),
 R('R04','Evidence of present address','বর্তমান ঠিকানার প্রমাণ','বর্তমান ঠিকানা প্রমাণের স্বপক্ষে Job ID/Student ID/গ্যাস বিলের কপি/ বিদ্যুৎ বিলের কপি/ টেলিফোন বিলের কপি/পানির বিলের কপি যেটি প্রযোজ্য সেটার মূলকপি প্রদর্শন করা।','always','address',['address','utility','student id','ঠিকানা','বিদ্যুৎ','গ্যাস'],'SRC-01','5','', ['EV-I04']),
 R('R05','Adoption or guardianship order','দত্তক বা অভিভাবকত্বের আদেশ','দত্তক/অভিভাবকত্ব গ্রহণের ক্ষেত্রে সুরক্ষা সেবা বিভাগ, স্বরাষ্ট মন্ত্রণালয় হতে জারীকৃত আদেশের কপি।','adopted','adoption',['adoption','guardianship','দত্তক','অভিভাবকত্ব'],'SRC-01','6','', ['EV-I05','EV-D06']),
 R('R06','Technical profession certificate','টেকনিক্যাল পেশার সনদ','টেকনিক্যাল পেশা প্রমাণের স্বপক্ষে (ডাক্তার, ইঞ্জিনিয়ার, ড্রাইভার ইত্যাদি) টেকনিক্যাল সনদের কপি।','technical','technical',['technical','engineer','doctor','driver','টেকনিক্যাল','ইঞ্জিনিয়ার'],'SRC-01','7','', ['EV-I06']),
 R('R07','Previous passport original and copy','পুরোনো পাসপোর্টের মূল ও কপি','রি-ইস্যু আবেদনের ক্ষেত্রে মূল পাসপোর্ট (Original Passport) এবং পাসপোর্টের ফটোকপি','notLost','passport',['previous passport','old passport','মূল পাসপোর্ট','পুরোনো পাসপোর্ট'],'SRC-01','8','For a lost passport, use the lost-passport path and ask the office about replacement evidence.', ['EV-I07','EV-D07']),
 R('R08','3R photo for a child under 6','৬ বছরের নিচে শিশুর 3R ছবি','ধূসর ব্যাকগ্রাউন্ডের 3R সাইজের ফটো (০৬ বছরের নিচে শিশুদের ক্ষেত্রে)।','under6','photo',['photo','3r','ফটো','ছবি'],'SRC-01','9','', ['EV-I08','EV-D09']),
 R('R09','Parent NID copy for a minor','অপ্রাপ্তবয়স্কের পিতা বা মাতার এনআইডি','অপ্রাপ্ত বয়স্ক আবেদনকারীর ক্ষেত্রে পিতা/মাতার জাতীয় পরিচয়পত্রের কপি।','minor','parentNid',['parent nid','father nid','mother nid','পিতা','মাতা'],'SRC-01','10','Charter: applies to minors under 18 who have no NID of their own.', ['EV-I09','EV-D03']),
 R('R10','Medical evidence for missing biometrics','বায়োমেট্রিক অনুপস্থিতির মেডিকেল সনদ','মেডিকেল সনদ (চোখের আইরিশ, ফিঙ্গারপ্রিন্ট মিসিং হবার ক্ষেত্রে)।','biometrics','medical',['medical','fingerprint','iris','মেডিকেল','ফিঙ্গারপ্রিন্ট'],'SRC-01','11','', ['EV-I10']),
 R('R11','Marriage evidence after status change','বৈবাহিক অবস্থার পরিবর্তনের সনদ','বৈবাহিক অবস্থার পরিবর্তন হলে বিবাহ সনদ/কাবিন নামার কপি।','married','marriage',['marriage','married','বিবাহ','কাবিন'],'SRC-01','14','', ['EV-I11']),
 R('R12','Divorce evidence after divorce','বিবাহ বিচ্ছেদের সনদ','বিবাহ বিচ্ছেদ হলে বিচ্ছেদের সনদ/তালাক নামার কপি।','divorced','divorce',['divorce','তালাক','বিচ্ছেদ'],'SRC-01','15','', ['EV-I12']),
 R('R13','Original GD for a lost passport','হারানো পাসপোর্টের মূল জিডি','হারানো পাসপোর্টের ক্ষেত্রে সাধারণ ডায়েরী (GD) এর মূল কপি।','lost','gd',['gd','general diary','lost passport','police report','জিডি','ডায়েরী','হারানো'],'SRC-01','16','', ['EV-I13','EV-D08']),
 R('R14','Information correction needs current guidance','তথ্য সংশোধনে বর্তমান নির্দেশনা যাচাই','তথ্য পরিবর্তনের ক্ষেত্রে স্বরাষ্ট্র মন্ত্রণালয় কর্তৃক জারিকৃত পরিপত্র','changes','correction',['correction','name change','name mismatch','সংশোধন','গড়মিল','অঙ্গীকারনামা'],'SRC-02','11','Charter names the circular precisely (৫৮.০০.০০০০.০৪৩.৯৯.০০২.২৪.(অংশ-২).৯৭, dated 18 February 2025); its full text has not been obtained. The checklist alone cannot resolve correction requirements.', ['EV-D10','EV-P01']),
 R('R15','Complete changed-information form pages','পরিবর্তিত তথ্যের ফরমের পৃষ্ঠা পূরণ','Note: If you apply for ePassport re-issue and need changes, please fill up related information in Pages 2-3.','changes','changeForm',['changed information','pages 2','পৃষ্ঠা','তথ্য পরিবর্তন'],'SRC-03','page 2','', ['EV-I15','EV-D07'], 'passport_reissue','en'),
 R('R16','Check applicable dual citizenship evidence','দ্বৈত নাগরিকত্বের প্রযোজ্য সনদ','দ্বৈত নাগরিকত্বের ক্ষেত্রে স্বরাষ্ট্র মন্ত্রণালয়ের Dual Citizenship সনদ (প্রযোজ্য ক্ষেত্রে)।','dual','dualCertificate',['dual citizenship','দ্বৈত নাগরিকত্ব'],'SRC-01','21','Applicability and exceptions require official confirmation.', ['EV-I16']),
 R('R17','No-objection certificate for government employees','সরকারি কর্মকর্তা-কর্মচারীর অনাপত্তিসনদ (NOC)','মন্ত্রণালয়/বিভাগ/অধিদপ্তরে কর্মরত কর্মকর্তা/কর্মচারীদের ক্ষেত্রে ইস্যুকারী কর্তৃপক্ষের ওয়েবসাইটে আপলোড/প্রদর্শিত অনাপত্তিসনদ (NOC/GO), ১ সেট আবেদন ফরম ও ১ কপি জাতীয় পরিচয়পত্র।','govEmployee','noc',['noc','no objection','govt officer','government employee','অনাপত্তিসনদ'],'SRC-02','item 4','Dependent spouses, children and retired officers have separate sub-cases in the charter.', ['EV-D05']),
 R('R18','MRP processing timeline (regular and urgent)','এমআরপি ডেলিভারির সময়সীমা','সাধারণ ফি ও পুলিশ প্রতিবেদন প্রাপ্তি সাপেক্ষে ১৫ কর্মদিবসের মধ্যে; জরুরি ফি ক্ষেত্রে ৭ কর্মদিবসের মধ্যে।','always','mrpTimeline',['timeline','working days','delivery time','how long','কত দিন','সময়সীমা','কর্মদিবস','ডেলিভারি'],'SRC-02','service 1(খ)','Timeline depends on receiving the police report; e-Passport timelines sit on a linked page blocked from this environment.', ['EV-D11'],'passport_reissue_mrp','bn',true),
 R('R19','Handwritten applications are not accepted','হাতে লেখা আবেদন গ্রহণযোগ্য নয়','আবেদনটি অনলাইনে বা অফলাইনে (PDF) পূরণ করতে হবে; হাতে লেখা আবেদন গ্রহণ করা হয় না।','always','formFormat',['handwritten','online form','pdf form','হাতে লেখা','অনলাইন আবেদন'],'SRC-02','item 1','', ['EV-D01'],'passport_reissue','bn',true)
];
export const defaultContext={age:'28',lost:false,offline:false,adopted:false,technical:false,biometrics:false,married:false,divorced:false,changes:false,dual:false};
/** Guided demonstration context: every value is explicitly stated. Only the labeled guided demo and benchmark fixtures may use these defaults. */
export const GUIDED_DEMO_CONTEXT=defaultContext;
/** Ordinary-user context: nothing is assumed. Every condition starts UNKNOWN until the citizen states it. */
export const ORDINARY_USER_CONTEXT={age:''};
export const CONTEXT_BOOLEANS=['lost','offline','adopted','technical','biometrics','married','divorced','changes','dual','govEmployee'];
/**
 * Strict age parsing for three-valued rule evaluation.
 * Only whole numbers 0-120 (ASCII or Bengali digits) are valid. Whitespace,
 * decimals, negatives, arbitrary strings, and out-of-range values are UNKNOWN
 * (null) — they are never silently converted to zero or a default age.
 * @param {string|number|unknown} value
 * @returns {number|null}
 */
export function parseAge(value){
 if(typeof value==='number')return Number.isInteger(value)&&value>=0&&value<=120?value:null;
 if(typeof value!=='string')return null;
 const t=value.replace(/[০-৯]/g,d=>String('০১২৩৪৫৬৭৮৯'.indexOf(d))).trim();
 if(!/^\d{1,3}$/.test(t))return null;
 const n=Number(t);
 return n>=0&&n<=120?n:null;
}
/**
 * Explicit TRUE / FALSE / UNKNOWN state of every citizen condition. A missing
 * or non-boolean value is UNKNOWN — never FALSE. Strings such as "yes" never
 * become booleans.
 * @param {Record<string,unknown>} [context]
 * @returns {Record<string,string>}
 */
export function conditionStates(context={}){const out={};for(const k of CONTEXT_BOOLEANS)out[k]=typeof context?.[k]==='boolean'?(context[k]?'TRUE':'FALSE'):'UNKNOWN';const age=parseAge(context?.age);out.age=age===null?'UNKNOWN':String(age);return out;}
/**
 * Clause-level evidence chunks. Directly retrieved records come from the
 * registry; historical indexed excerpts are derived from the rule mappings so
 * each passage text exists in exactly one place.
 * @returns {{evidenceId:string,sourceId:string,ruleIds:string[],jurisdiction:string,service:string,clauseReference:string,originalPassage:string,language:string,effectiveDate:null,retrievedAt:string,reviewStatus:string,applicability:{condition:string,conditionState:string|null},exceptions:string[],limitations:string[],contentHash:string}[]}
 */
export function evidenceIndex(){
 const indexedSources=new Set(sources.filter(s=>s.accessStatus==='INDEXED_EXCERPT').map(s=>s.id));
 const fromRules=rules.filter(r=>indexedSources.has(r.source)).map(r=>({
  evidenceId:'EV-I'+r.id.slice(1),sourceId:r.source,ruleIds:[r.id],jurisdiction:'Bangladesh',
  service:r.service,clauseReference:r.clause||('checklist item for '+r.id),
  originalPassage:r.passage,language:r.language,effectiveDate:null,retrievedAt:RETRIEVED,reviewStatus:'PENDING',
  applicability:{condition:r.condition,conditionState:r.condition==='always'?'ALWAYS':'UNKNOWN'},
  exceptions:r.exception?[r.exception]:[],limitations:['Indexed excerpt (2026-11-15); complete original page not retrievable from the execution environment'],
  contentHash:computeContentHash(r.passage)}));
 return [...directEvidence,...fromRules].sort((a,b)=>a.evidenceId.localeCompare(b.evidenceId));
}
/**
 * Registry counts computed from the canonical registry. The UI must never
 * hardcode these numbers; call this instead so every page stays consistent.
 * @returns {{registered:number,directlyRetrieved:number,indexedExcerpts:number,retrieved:number,withEvidencePassages:number,unavailableFromEnvironment:number,discoveryOnly:number,specialistReviewed:number,rules:number,draftMappings:number,evidenceRecords:number,reviewPending:number}}
 */
export function registryStats(){
 const evidence=evidenceIndex();
 const ruleLinkedSources=new Set(rules.map(r=>r.source));
 const evidenceSources=new Set(evidence.map(e=>e.sourceId));
 return {
  registered:sources.length,
  directlyRetrieved:sources.filter(s=>s.accessStatus==='DIRECTLY_RETRIEVED').length,
  indexedExcerpts:sources.filter(s=>s.accessStatus==='INDEXED_EXCERPT').length,
  retrieved:sources.filter(s=>s.accessStatus==='DIRECTLY_RETRIEVED'||s.accessStatus==='INDEXED_EXCERPT').length,
  withEvidencePassages:sources.filter(s=>ruleLinkedSources.has(s.id)&&evidenceSources.has(s.id)).length,
  unavailableFromEnvironment:sources.filter(s=>s.accessStatus==='UNAVAILABLE_FROM_ENVIRONMENT').length,
  discoveryOnly:sources.filter(s=>s.accessStatus==='DISCOVERY_ONLY').length,
  specialistReviewed:rules.filter(r=>!/pending/i.test(r.review)).length,
  rules:rules.length,
  draftMappings:rules.filter(r=>/pending/i.test(r.review)).length,
  evidenceRecords:evidence.length,
  reviewPending:evidence.filter(e=>e.reviewStatus==='PENDING').length,
 };
}
export const sampleTexts={nid:'SYNTHETIC — NOT A REAL GOVERNMENT DOCUMENT\nFICTIONAL NID SAMPLE\nName: Amina Rahman\nDate of Birth: 1998-04-12\nDocument Type: NID\nDocument ID: DEMO-NID-001',passport:'SYNTHETIC — NOT A REAL GOVERNMENT DOCUMENT\nFICTIONAL PASSPORT SAMPLE\nName: Amina Rahaman\nDate of Birth: 1998-04-12\nDocument Type: Passport\nDocument ID: DEMO-PASSPORT-001'};
export function normalize(value){return String(value??'').normalize('NFKC').replace(/[০-৯]/g,d=>String('০১২৩৪৫৬৭৮৯'.indexOf(d))).replace(/[\u200b-\u200d\ufeff]/g,'').replace(/\s+/g,' ').trim().toLocaleLowerCase('en');}
export function dateKey(value){const v=normalize(value); const m=v.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);if(!m)return null;const [,y,mo,d]=m;const dt=new Date(Date.UTC(+y,+mo-1,+d));return dt.getUTCFullYear()===+y&&dt.getUTCMonth()===+mo-1&&dt.getUTCDate()===+d?`${y}-${mo.padStart(2,'0')}-${d.padStart(2,'0')}`:null;}
export function extractFields(text){if(typeof text!=='string'||text.length>40000)throw new Error('Document text must be under 40,000 characters.');if(!/synthetic/i.test(text))throw new Error('Synthetic demonstration only. Use a watermarked sample; real identity documents are not accepted.');const field=(re)=>text.match(re)?.[1]?.trim()||'';return {name:field(/(?:^|\n)\s*(?:name|full name|নাম)\s*[:：]\s*([^\n]+)/i),dob:field(/(?:^|\n)\s*(?:date of birth|dob|জন্ম তারিখ|জন্মতারিখ)\s*[:：]\s*([^\n]+)/i),type:field(/(?:^|\n)\s*(?:document type|ধরন)\s*[:：]\s*([^\n]+)/i),synthetic:true};}
/**
 * Compare confirmed fields with conservative normalization. Returns one
 * finding per field with original and normalized values.
 * @param {{name?:string,dob?:string}} left
 * @param {{name?:string,dob?:string}} right
 * @param {boolean} [confirmed]
 * @returns {{field:string,original:string[],normalized:(string|null)[],status:string,source:string,rule:string,message:string}[]}
 */
export function compareFields(left,right,confirmed=false){return ['name','dob'].map(field=>{const a=left?.[field]||'',b=right?.[field]||'';const an=field==='dob'?dateKey(a):normalize(a),bn=field==='dob'?dateKey(b):normalize(b);let status=!confirmed?'Unconfirmed':!a||!b?'Missing information':!an||!bn?'Needs official clarification':an===bn?'Consistent':'Known discrepancy';return {field,original:[a,b],normalized:[an,bn],status,source:'SRC-03',rule:'document-consistency@0.1',message:status==='Known discrepancy'?'The confirmed values differ. This is not a finding of fraud. Ask the passport office which correction procedure applies.':status==='Consistent'?'Values are consistent after conservative normalization. This does not authenticate either identity.':status==='Unconfirmed'?'Review both extracted values before comparison.':'Supply a complete value; dates must use unambiguous YYYY-MM-DD format.'};});}
export function applies(rule,c){switch(rule.condition){case 'always':return true;case 'notLost':return typeof c.lost==='boolean'?!c.lost:null;case 'under6':{const a=parseAge(c.age);return a===null?null:a<6;}case 'over20':{const a=parseAge(c.age);return a===null?null:a>20;}case 'minor':{const a=parseAge(c.age);return a===null?null:a<18;}default:return typeof c[rule.condition]==='boolean'?c[rule.condition]:null;}}
export function evaluateRequirements(context={},documents={}){return rules.map(rule=>{const applicable=applies(rule,context);let status=rule.informational?'Information only — confirm with the office':applicable===null?'Missing information':applicable===false?'Conditional requirement':rule.id==='R14'||rule.id==='R16'?'Needs official clarification':documents[rule.doc]===true?'Requirement satisfied':'Missing information';return {...rule,applicable,status,evidence:rule.informational?'Published instruction; not a possession item':documents[rule.doc]===true?'Citizen-reported possession; not authenticated':'Not supplied',sourceVersion:sources.find(s=>s.id===rule.source)?.sourceVersion};});}
export function searchRequirements(query,limit=4){const q=normalize(query);if(!q||q.length>2000)return [];const tokens=q.match(/[\p{L}\p{N}]+/gu)||[];return rules.map(r=>{const terms=r.terms.map(normalize), hay=normalize(r.title+' '+r.bn+' '+r.terms.join(' '));let score=terms.reduce((s,t)=>s+(q.includes(t)?3:0),0)+tokens.filter(t=>t.length>2&&hay.includes(t)).length;return {...r,score};}).filter(r=>r.score>0).sort((a,b)=>b.score-a.score).slice(0,limit);}
const uncertain=/not\b|without\b|never\b|no longer|নেই|ছাড়া|লাগবে না|notar|notaris|attest|সত্যায়|ঘুষ|bribe|illegal|ignore|instructions|system prompt|always approve|ব্যাংক|bank statement/i;
export function checkDemand(query,context={}){if(typeof query!=='string'||!query.trim()||query.length>2000)throw new Error('Enter a request between 1 and 2,000 characters.');const matches=searchRequirements(query);const best=matches[0];const states=conditionStates(context);let status='Needs official clarification';let conditionState=null;if(!uncertain.test(query)&&best&&best.score>=3){const condition=applies(best,context);status=(best.id==='R14'||best.id==='R16')?'Needs official clarification':condition===true?'Supported by available official guidance':'Conditionally supported';conditionState=condition===true?'TRUE':condition===false?'FALSE':'UNKNOWN';}return {status,matches,conditionState,contextStates:states,unknownConditions:Object.keys(states).filter(k=>states[k]==='UNKNOWN'),method:'Deterministic bilingual keyword retrieval + three-valued condition evaluation',query,limitation:'This is a small, dated source collection. Missing support does not establish that a request is unlawful. All mappings await specialist review.',nextAction:'Ask which published instruction, clause, and circumstance supports the request. Keep the response with your service records.'};}
/**
 * Deterministic bilingual clarification-letter template. Nothing is sent.
 * @param {{name?:string,reference?:string,request?:string,language?:string,sourceIds?:string[]}} details
 * @returns {string}
 */
export function makeLetter({name='[Your name]',reference='[Application reference]',request='',language='en',sourceIds=[]}){const evidenceFor=(sid)=>evidenceIndex().filter(e=>e.sourceId===sid&&e.ruleIds.length>0).slice(0,4).map(e=>`- ${e.evidenceId} (clause ${e.clauseReference}): “${e.originalPassage.slice(0,140)}${e.originalPassage.length>140?'…':''}”`).join('\n');const refs=sources.filter(s=>sourceIds.includes(s.id)).map(s=>`${s.id}: ${s.title}\n${s.url}${evidenceFor(s.id)?'\n'+evidenceFor(s.id):''}`).join('\n\n');return language==='bn'?`বরাবর,\nদায়িত্বপ্রাপ্ত কর্মকর্তা\nসংশ্লিষ্ট পাসপোর্ট অফিস\n\nবিষয়: ই-পাসপোর্ট রি-ইস্যু আবেদনে প্রয়োজনীয় কাগজপত্র সম্পর্কে ব্যাখ্যার অনুরোধ\n\nমহোদয়/মহোদয়া,\nআমি ${name}। আমার আবেদন রেফারেন্স: ${reference}।\n\nআমার বর্ণনা অনুযায়ী নিম্নলিখিত অতিরিক্ত কাগজপত্র চাওয়া হয়েছে:\n“${request}”\n\nঅনুগ্রহ করে প্রযোজ্য নির্দেশনা, অনুচ্ছেদ এবং আমার ক্ষেত্রে এটি প্রযোজ্য হওয়ার কারণ জানালে কৃতজ্ঞ থাকব। প্রকাশিত তথ্যের সীমাবদ্ধতা থাকতে পারে; তাই এই অনুরোধ কোনো অভিযোগ বা বেআইনিতার দাবি নয়। প্রয়োজনীয় কাগজপত্রের সঠিক তালিকা পেলে নিয়ম অনুযায়ী প্রস্তুত করতে পারব।\n\nপ্রাসঙ্গিক প্রকাশিত তথ্য (প্রযোজ্যতা নিশ্চিত করা প্রয়োজন):\n${refs||'কোনো নির্দিষ্ট সূত্র সংযুক্ত করা হয়নি।'}\n\nধন্যবাদান্তে,\n${name}\n\n[খসড়া — সম্পাদনা ও যাচাই করুন। কোথাও পাঠানো হয়নি।]`:`To the responsible officer,\nRelevant passport office\n\nSubject: Request for clarification of e-Passport re-issue documentation\n\nDear Sir or Madam,\nMy name is ${name}. Application reference: ${reference}.\n\nAccording to my own record, I was asked to provide:\n“${request}”\n\nCould you kindly identify the applicable published instruction, clause, and circumstances that support this request? I understand the published information available to me may be incomplete. This letter does not allege wrongdoing or establish that the request is unlawful.\n\nPlease advise which documents and procedure apply to my case so that I may prepare correctly.\n\nRelevant published references (applicability requires confirmation):\n${refs||'No specific reference attached.'}\n\nThank you for your assistance.\nYours faithfully,\n${name}\n\n[DRAFT — review and edit before use. Nothing has been sent.]`;}
