import {duplicate,snapshot,importTemplate,sections,groups,types,questions,normalizeDraft,templates} from './model.js';
function requireValid(value){if(!value)throw Error('无法读取此备份，请选择简历工坊导出的完整 JSON 文件。');}
const id=x=>typeof x==='string'&&/^[a-zA-Z0-9_-]{1,80}$/.test(x)&&!(x in Object.prototype);
const date=x=>typeof x==='string'&&Number.isFinite(Date.parse(x));
const strings=o=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.values(o).every(v=>typeof v==='string');
function list(rows,check){
 requireValid(Array.isArray(rows));
 const seen=new Set();
 for(const r of rows){
   requireValid(r&&id(r.id)&&!seen.has(r.id));seen.add(r.id);check(r);
 }
}
function experience(e){
 requireValid(Object.hasOwn(types,e.type)&&['title','raw','role','tools','outcome'].every(k=>typeof e[k]==='string'));
}
function content(r){
 if(r.match)requireValid(typeof r.match.text==='string'&&typeof r.match.source==='string'&&date(r.match.at)&&Number.isFinite(r.match.score)&&[r.match.matched,r.match.missing].every(a=>Array.isArray(a)&&a.every(s=>typeof s==='string')));

 requireValid(id(r.id)&&date(r.updated)&&typeof r.name==='string'&&strings(r.profile)&&strings(r.titles||{}));
 requireValid(id(r.template)&&Array.isArray(r.order)&&Array.isArray(r.hidden)&&[...r.order,...r.hidden].every(k=>typeof k==='string'&&Object.hasOwn(sections,k)));
 requireValid(new Set(r.order).size===r.order.length&&typeof r.summary==='string'&&typeof r.internship==='string');
 requireValid(typeof r.style.color==='string'&&id(r.style.id));
 importTemplate({...r.style,schema:1});
 normalizeDraft(r);
 for(const k of Object.keys(groups))list(r.rows[k],row=>{
   requireValid(strings(row)&&Object.keys(groups[k]).every(key=>typeof row[key]==='string'));
 });
 list(r.entries,e=>requireValid(typeof e.title==='string'&&typeof e.text==='string'&&(!e.source||id(e.source))));
 list(r.shapes,s=>{
   requireValid(['rect','line','image','text'].includes(s.type)&&['x','y','w','h','page'].every(k=>Number.isFinite(s[k]))&&Number.isInteger(s.page)&&s.page>=1&&s.page<=200);
   if(s.type==='image')requireValid(typeof s.src==='string'&&/^data:image\/(webp|png|jpeg);base64,[a-z0-9+/=]+$/i.test(s.src));
 });
}
export function planRestore(text,local){
 const x=JSON.parse(text,(k,v)=>{
   requireValid(!['__proto__','constructor','prototype'].includes(k));
   return v;
 });
 requireValid(x?.schema===1);
 list(x.custom,t=>{requireValid(!templates.some(v=>v.id===t.id));importTemplate({...t,schema:1});});
 list(x.library,e=>{experience(e);requireValid(date(e.updated));});
 list(x.drafts,r=>{
   content(r);list(r.history,h=>{requireValid(date(h.at));content(h.content);});
 });
 if(x.wizard){
   const w=x.wizard;
   requireValid(Array.isArray(w.entries)&&w.entries.length>0);
   requireValid([0,1,2,3].includes(w.step)&&strings(w.profile)&&w.review&&typeof w.review==='object');
   list(w.entries,experience);
   for(const [key,item] of Object.entries(w.review))requireValid(id(key)&&typeof item.text==='string'&&['pending','accept','skip'].includes(item.choice));
   if(w.step===3)for(const e of w.entries)if(e.raw.trim())requireValid(w.review[e.id]);
   if(w.removed){
     requireValid(Array.isArray(w.removed));
     for(const item of w.removed){
       requireValid(id(item.entry.id)&&Number.isInteger(item.index));experience(item.entry);
       if(item.review)requireValid(typeof item.review.text==='string');
     }
   }
   w.prompts=Object.fromEntries(w.entries.map(e=>[e.id,questions(e,true)]));
 }
 const changes={},counts=[];
 let skipped=0;
 for(const key of ['drafts','library','custom']){
   const ids=new Set(local[key].map(item=>item.id));
   const added=x[key].filter(item=>!ids.has(item.id));
   changes[key]=local[key].concat(added);counts.push(added.length);
   skipped+=x[key].length-added.length;
 }
 if(x.wizard&&!local.wizard)changes.wizard=x.wizard;
 else if(x.wizard)skipped++;
 const allowed=new Set([...templates,...changes.custom].map(t=>t.id));
 const fav=new Set(local.favorites||[]);
 const previous=fav.size;
 if(Array.isArray(x.favorites))for(const key of x.favorites)if(allowed.has(key))fav.add(key);
 changes.favorites=[...fav];
 const added=counts.reduce((a,b)=>a+b,0)+Number(Boolean(changes.wizard))+fav.size-previous;
 const summary='简历 '+counts[0]+' 份，经历 '+counts[1]+' 条，模板 '+counts[2]+' 款'+(changes.wizard?'，分步草稿 1 份':'')+(fav.size>previous?'，收藏 '+(fav.size-previous)+' 项':'')+'。';
 const existing=new Map(local.drafts.map(d=>[d.id,d]));
 const conflicts=x.drafts.filter(d=>existing.has(d.id)&&JSON.stringify(existing.get(d.id))!==JSON.stringify(d))
   .map(incoming=>({incoming,current:existing.get(incoming.id)}));
 function resolve(choices){
   const drafts=changes.drafts.slice();
   conflicts.forEach(({incoming,current},i)=>{
     if(choices[i]==='copy'){
       const copy=duplicate(incoming,incoming.name+'（备份）');
       copy.history=incoming.history;
       drafts.push(copy);
     }else if(choices[i]==='replace'){
       drafts[drafts.indexOf(current)]={...incoming,history:[snapshot(current,'合并备份前'),...current.history,...incoming.history.filter(h=>!current.history.some(v=>v.id===h.id))]};
     }
   });
   return {...changes,drafts};
 }
 return {changes,summary,skipped,added,conflicts,resolve};
}
