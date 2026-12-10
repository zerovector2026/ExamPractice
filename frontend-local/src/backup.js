import { all, putMany, id } from './db.js';
export async function exportData(bankId=null) {
  const [banks,questions,attempts,imports,sessions]=await Promise.all(['banks','questions','attempts','imports','sessions'].map(all));
  const selected=banks.filter(b=>!bankId||b.id===bankId), ids=new Set(selected.map(b=>b.id));
  const payload={format:'exam-practice-local',version:1,exportedAt:new Date().toISOString(),banks:selected,questions:questions.filter(q=>ids.has(q.bankId)),attempts:attempts.filter(a=>ids.has(a.bankId)),imports:imports.filter(x=>!bankId||x.bankId===bankId),sessions:sessions.filter(s=>!bankId||s.bankId===bankId)};
  return new Blob([JSON.stringify(payload,null,2)],{type:'application/json'});
}
function fromMasterExport(data) {
  if (!data.bank || !Array.isArray(data.questions)) throw new Error('Invalid master bank export.');
  const bankId = `master-bank-${data.bank.id}`;
  const bank = { id:bankId, name:data.bank.title||'Imported bank', description:data.bank.description||'', createdAt:data.bank.created_at||data.exported_at||new Date().toISOString(), updatedAt:data.bank.updated_at||data.exported_at||new Date().toISOString(), importedFrom:'master' };
  const questions = data.questions.map(item => {
    const stats=item.stats||{};
    return { id:`master-question-${item.id}`, bankId, question:item.stem||'', type:item.kind==='fill'||item.kind==='short'?'blank':item.kind==='multiple'?'multiple':'single', options:Array.isArray(item.options)?item.options:[], answers:Array.isArray(item.answers)?item.answers:[], explanation:item.explanations||{zh:item.explanation||'',ja:'',en:''}, wrongCount:Number(stats.wrong_count||0), correctCount:Number(stats.correct_count||0), dismissed:Boolean(stats.dismissed), source:item.source||'master-import', createdAt:item.created_at||data.exported_at||new Date().toISOString(), updatedAt:item.updated_at||data.exported_at||new Date().toISOString() };
  });
  return { format:'exam-practice-local', version:1, banks:[bank], questions, attempts:[], imports:[], sessions:[] };
}
export async function restoreData(file) {
  let data=JSON.parse(await file.text());
  if(data.format==='exam-practice-master'&&data.version===1)data=fromMasterExport(data);
  if(data.format!=='exam-practice-local'||!Array.isArray(data.banks)||!Array.isArray(data.questions)) throw new Error('Unrecognized backup format.');
  for(const bank of data.banks) bank.id ||=id();
  await putMany('banks',data.banks);
  for(const name of ['questions','attempts','imports','sessions']) if(Array.isArray(data[name])&&data[name].length) await putMany(name,data[name]);
  return data.banks.length;
}
export function download(blob,name) { const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000); }
