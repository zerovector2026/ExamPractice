import { createWorker } from 'tesseract.js';
import { id } from './db.js';
let workerPromise;
let progressHandler;
async function worker() { if(!workerPromise) workerPromise=createWorker('eng+jpn',1,{logger:m=>{if(m.status==='recognizing text') progressHandler?.(m.progress);}}); return workerPromise; }
export async function recognize(files,onItem,onProgress) {
  // Single shared worker keeps memory and CPU bounded regardless of selected file count.
  const w=await worker(); const out=[];
  for(let i=0;i<files.length;i++){ const f=files[i]; progressHandler=p=>onProgress?.(i,p); if(f.size>20*1024*1024){const item={id:id(),name:f.name,error:'File exceeds 20 MB.',status:'error'};out.push(item);onItem?.(item,i+1,files.length);continue;} try { const result=await w.recognize(f); const item={id:id(),name:f.name,text:result.data.text,status:'done'}; out.push(item); onItem?.(item,i+1,files.length); }catch(e){const item={id:id(),name:f.name,error:e.message,status:'error'};out.push(item);onItem?.(item,i+1,files.length);} }
  progressHandler=null;
  return out;
}
