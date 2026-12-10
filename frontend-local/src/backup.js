import { all, putMany, id } from './db.js';
export async function exportData(bankId=null) {
  const [banks,questions,attempts,imports,sessions]=await Promise.all(['banks','questions','attempts','imports','sessions'].map(all));
  const selected=banks.filter(b=>!bankId||b.id===bankId), ids=new Set(selected.map(b=>b.id));
  const payload={format:'exam-practice-local',version:1,exportedAt:new Date().toISOString(),banks:selected,questions:questions.filter(q=>ids.has(q.bankId)),attempts:attempts.filter(a=>ids.has(a.bankId)),imports:imports.filter(x=>!bankId||x.bankId===bankId),sessions:sessions.filter(s=>!bankId||s.bankId===bankId)};
  return new Blob([JSON.stringify(payload,null,2)],{type:'application/json'});
}
export async function restoreData(file) { const data=JSON.parse(await file.text()); if(data.format!=='exam-practice-local'||!Array.isArray(data.banks)||!Array.isArray(data.questions)) throw new Error('Unrecognized backup format.'); for(const bank of data.banks) bank.id ||=id(); await putMany('banks',data.banks); for(const name of ['questions','attempts','imports','sessions']) if(Array.isArray(data[name])) await putMany(name,data[name]); return data.banks.length; }
export function download(blob,name) { const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000); }
