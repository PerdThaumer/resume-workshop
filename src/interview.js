import {copy,row,uid,templates,sections,groups} from './model.js';

const education=['school','major','grade','degree','gpa','rank','courses'];
const lists=['projects','internship','awards','skills','certificates','entries'];
const list=(draft,key)=>key==='entries'?draft.entries:draft.rows[key];
const keys=key=>key==='entries'?['title','text']:Object.keys(groups[key]).filter(k=>k!=='link');
const pick=(obj,fields)=>Object.fromEntries(fields.filter(k=>obj[k]?.trim()).map(k=>[k,obj[k]]));

// Keep contact data, original notes, links and private history out of model context.
export function material(draft){
  const visible=k=>!draft.hidden.includes(k);
  const resume={};
  if(visible('education'))Object.assign(resume,{education:pick(draft.profile,education)});
  if(visible('summary')&&draft.summary)resume.summary=draft.summary;
  if(visible('internship')&&draft.internship)resume.previousInternship=draft.internship;
  for(const section of lists){
    if(!visible(section)||!list(draft,section).length)continue;
    resume[section]=list(draft,section).map((item,index)=>({index,...pick(item,keys(section))}));
  }
  return resume;
}
const clean=value=>typeof value==='string'?value.trim():'';
export function proposal(source,text){
  let out;
  try{out=JSON.parse(text.trim().replace(/^\s*```(?:json)?\s*|\s*```\s*$/gi,''));}catch{}
  const invalid=()=>{throw Error('AI 返回的内容无法安全写入，请重新发送。原稿未改变。');};
  if(!out||!Array.isArray(out.changes)||out.changes.length>30||(!clean(out.note)&&!clean(out.question)&&!out.changes.length))invalid();
  const draft=copy(source);
  const touched=new Set();
  const counts=Object.fromEntries(lists.map(k=>[k,list(draft,k).length]));
  for(const change of out.changes){
    const key=change?.section;
    if(!['education','summary',...lists].includes(key))invalid();
    if(draft.hidden.includes(key))continue;
    const assign=(obj,fields)=>{
      let changed=false;
      for(const field of fields){
        const value=clean(change[field]);
        if(!value||obj[field]===value)continue;
        if(value.length>(field==='text'||field==='courses'?12000:200))invalid();
        obj[field]=value;
        changed=true;
        touched.add(sections[key]);
      }
      return changed;
    };
    if(key==='education')assign(draft.profile,education);
    else if(key==='summary'){
      const summary={text:draft.summary};
      if(assign(summary,['text']))draft.summary=summary.text;
    }else{
      const index=change.index;
      if(!Number.isInteger(index)||index< -1||index>=counts[key])invalid();
      const items=list(draft,key);
      const item=index>=0?items[index]:key==='entries'?{id:uid(),title:'',text:'',raw:'',confirmed:true}:row(key);
      if(!assign(item,keys(key)))continue;
      if(index===-1){
        if(!item.title&&!item.text)invalid();
        if(items.some(e=>e.title===item.title&&e.text===item.text))continue;
        items.push(item);
      }
    }
  }
  return {draft,touched:[...touched],note:clean(out.note),question:clean(out.question),
    directions:Array.isArray(out.directions)?[...new Set(out.directions.map(clean).filter(x=>x&&x.length<=40))].slice(0,3):[],
    layout:templates.find(t=>t.id===out.layout)};
}
