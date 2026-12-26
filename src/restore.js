import {copy,materialItems,uid,uniqueName,snapshot,importTemplate,sections,groups,types,questions,normalizeDraft,templates} from './model.js';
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
   requireValid(strings({...row,confirmed:""})&&(row.confirmed===undefined||typeof row.confirmed==="boolean")&&Object.keys(groups[k]).every(key=>typeof row[key]==='string'));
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
 const conflicts=[];
 for(const key of ['drafts','library','custom']){
   const existing=new Map(local[key].map(item=>[item.id,item]));
   for(const incoming of x[key]){
     const current=existing.get(incoming.id);
     if(current&&JSON.stringify(current)!==JSON.stringify(incoming))conflicts.push({key,incoming,current});
   }
 }
 if(x.wizard&&local.wizard&&JSON.stringify(x.wizard)!==JSON.stringify(local.wizard))
   conflicts.push({key:'wizard',incoming:x.wizard,current:local.wizard});
 function resolve(choices){
   const result={...changes,drafts:[...changes.drafts],library:[...changes.library],custom:[...changes.custom]};
   const remap={library:new Map(),custom:new Map(),drafts:new Map()};
   const imported=new Set(result.drafts.slice(local.drafts.length));
   conflicts.forEach(({key,incoming,current},i)=>{
     const choice=choices[i];
     if(key==='wizard'){
       if(choice==='replace')result.wizard=incoming;
       return;
     }
     const list=result[key];
     if(choice==='copy'){
       const item=structuredClone(incoming);
       item.id=uid();
       remap[key].set(incoming.id,item.id);
       if(key==='library')item.title=(item.title||types[item.type])+'（备份）';
       else if(key==='custom'){
         const base=item.name.slice(0,38)+'（备份）';
         item.name=uniqueName(base,list);
       }else item.name=uniqueName(item.name+'（备份）',list);
       if(key==='drafts'){
         item.parentId=current.id;item.archived=false;
         imported.add(item);
       }
       list.push(item);
     }else if(choice==='replace'){
       let item=incoming;
       if(key==='drafts'){
         item={...incoming,parentId:current.parentId,history:[snapshot(current,'合并备份前'),...current.history,...incoming.history.filter(h=>!current.history.some(v=>v.id===h.id))]};
         imported.add(item);
       }
       list[list.indexOf(current)]=item;
     }
   });
   result.drafts=result.drafts.map(d=>{
     if(!imported.has(d))return d;
     const r=structuredClone(d);
     const previous=local.drafts.find(v=>v.id===r.id);
     const oldIds=new Set(previous?.history.map(h=>h.id));
     const incomingHistory=r.history.filter((h,i)=>!(previous&&i===0)&&!oldIds.has(h.id));
     return rebindDraft(r,remap,incomingHistory);
   });
   result.favorites=[...new Set([...(local.favorites||[]),...(Array.isArray(x.favorites)?x.favorites:[])
     .filter(id=>allowed.has(id)).map(id=>remap.custom.get(id)||id)])];
   if(result.wizard){
     const w=result.wizard=structuredClone(result.wizard);
     for(const entry of [...w.entries,...(w.removed||[]).map(v=>v.entry)]){
       const old=entry.id,next=remap.library.get(old);
       if(!next||entry.detached)continue;
       entry.id=next;
       for(const list of [w.review,w.prompts])if(Object.hasOwn(list,old)){
         list[next]=list[old];delete list[old];
       }
     }
     requireValid(new Set(w.entries.map(e=>e.id)).size===w.entries.length);
   }
   for(const [key,ids] of Object.entries(remap)){
     const present=new Set(result[key].map(v=>v.id));
     requireValid([...ids.values()].every(id=>present.has(id)));
   }
   return result;
 }
 return {changes,summary,skipped,added,conflicts,resolve};
}

// Allow older, indented JSON files. Measure the compact merged workspace separately.
export const backupLimit=40*1024*1024;
export const workspaceLimit=16*1024*1024-4096;
export function backupBlob(data){
 const {schema=1,drafts,library,custom,wizard,favorites}=data;
 return new Blob([JSON.stringify({schema,drafts,library,custom,wizard,favorites})],{type:'application/json'});
}
export function checkMerge(data,changes){
 const size=new Blob([JSON.stringify({...data,...changes})]).size;
 if(size>workspaceLimit)throw Error('合并后超出工作区容量，请减少副本或清理不需要的记录后重试。当前资料未修改。');
 return size;
}

// Rebind only restored records. Existing drafts and local snapshots keep their own references.
export function rebindDraft(draft,maps,versions=draft.history){
  const parent=maps.drafts.get(draft.parentId);
  if(parent&&parent!==draft.id)draft.parentId=parent;
  for(const part of [draft,...versions.map(h=>h.content)]){
    part.id=draft.id;
    part.parentId=draft.parentId;
    for(const {item} of materialItems(part)){
      if(maps.library.has(item.source))item.source=maps.library.get(item.source);
    }
    if(maps.custom.has(part.template)){
      part.template=maps.custom.get(part.template);
      part.style.id=part.template;
    }
  }
  return draft;
}
export function trashChanges(data,selected,decisions,purge=false){
  const done=new Set(),changes={},maps={library:new Map(),drafts:new Map(),custom:new Map()},restoredDrafts=[];
  for(const {kind,item,id} of selected){
    if(!purge){
      const list=changes[kind]??=[...data[kind]];
      let restored=copy(item);
      if(list.some(r=>r.id===item.id)){
        if(decisions.get(id)!=='copy')continue;
        restored.id=uid();maps[kind].set(item.id,restored.id);
        if(kind==='drafts'){
          restored.name=uniqueName((item.name||'未命名简历')+'（恢复副本）',list);
          restored.parentId=item.id;
        }else restored.title=(item.title||types[item.type])+'（恢复副本）';
      }
      list.unshift(restored);
      if(kind==='drafts')restoredDrafts.push(restored);
    }
    done.add(id);
  }
  for(const restored of restoredDrafts)rebindDraft(restored,maps);
  changes.trash=data.trash.filter(t=>!done.has(t.id));
  return changes;
}
