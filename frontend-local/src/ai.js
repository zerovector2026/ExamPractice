import { gcm } from '@noble/ciphers/aes.js';
import { pbkdf2 } from '@noble/hashes/pbkdf2.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { get, put } from './db.js';

const ITERATIONS = 310000;
const encoder = new TextEncoder();
const randomBytes = n => crypto.getRandomValues(new Uint8Array(n));
const derive = (password,salt) => pbkdf2(sha256,encoder.encode(password),salt,{c:ITERATIONS,dkLen:32});

export async function saveConfig(data) {
  const old = await get('settings','ai') || { id:'ai' };
  const cfg = { ...old, id:'ai', baseUrl:data.baseUrl.trim().replace(/\/$/,''), model:data.model.trim(), temperature:Number(data.temperature), maxTokens:Number(data.maxTokens) };
  if (data.apiKey) {
    if (!data.password || data.password.length < 8) throw new Error('Encryption password must contain at least 8 characters.');
    const salt=randomBytes(16),nonce=randomBytes(12),key=derive(data.password,salt),ciphertext=gcm(key,nonce).encrypt(encoder.encode(data.apiKey));
    cfg.secret={version:2,salt:Array.from(salt),nonce:Array.from(nonce),ciphertext:Array.from(ciphertext)};
  }
  return put('settings',cfg);
}
export async function unlockKey(password) {
  const cfg=await get('settings','ai'); if (!cfg?.secret) throw new Error('No encrypted API key saved.');
  const secret=cfg.secret;if(secret.version!==2)throw new Error('Unsupported encrypted key format. Please save the API key again.');
  const key=derive(password,new Uint8Array(secret.salt));
  try{return new TextDecoder().decode(gcm(key,new Uint8Array(secret.nonce)).decrypt(new Uint8Array(secret.ciphertext)));}
  catch{throw new Error('Incorrect encryption password or damaged key data.');}
}
export async function clearKey() { const cfg=await get('settings','ai'); if(cfg){ delete cfg.secret; await put('settings',cfg); } }
export async function requestQuestions(text, apiKey, language='zh') {
  const cfg=await get('settings','ai'); if(!cfg?.baseUrl||!cfg.model||!apiKey) throw new Error('Configure API URL, model and key first.');
  const prompt=`Extract all questions from the supplied OCR text. Preserve original language and code. Return only a JSON array. Each item: {"type":"single|multiple|blank","question":"...","options":[{"key":"A","text":"..."}],"answers":["A"],"explanation":{"zh":"...","en":"...","ja":"..."}}. Determine answers carefully. Write the explanation in all three languages: Chinese, English, and Japanese. For blanks, answers are accepted strings and options is []. Do not invent missing options; include what is present and do not omit any question.\n\nOCR TEXT:\n${text}`;
  let response;
  try { response=await fetch(`${cfg.baseUrl}/chat/completions`,{method:'POST',headers:{'Content-Type':'application/json','Authorization':`Bearer ${apiKey}`},body:JSON.stringify({model:cfg.model,temperature:cfg.temperature,max_tokens:cfg.maxTokens,messages:[{role:'system',content:'You extract and solve exam questions. Return valid JSON only.'},{role:'user',content:prompt}]})}); }
  catch(e){throw new Error(`API request failed. Check URL and CORS settings. ${e.message}`);}
  if(!response.ok) throw new Error(`API ${response.status}: ${(await response.text()).slice(0,500)}`);
  const payload=await response.json(); let content=payload.choices?.[0]?.message?.content; if(Array.isArray(content)) content=content.map(x=>x.text||'').join('\n');
  content=String(content||'').replace(/^```(?:json)?\s*/i,'').replace(/\s*```$/,''); const start=content.indexOf('['), end=content.lastIndexOf(']'); if(start<0||end<start) throw new Error('AI response was not a JSON array.');
  const parsed=JSON.parse(content.slice(start,end+1)); if(!Array.isArray(parsed)) throw new Error('AI response must be an array.'); return parsed;
}
