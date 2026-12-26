export function uid() {
  const c=globalThis.crypto;
  if (typeof c?.randomUUID==='function') return c.randomUUID();
  if (typeof c?.getRandomValues!=='function') {
    throw Object.assign(Error('ID_GENERATOR_UNAVAILABLE'),{
      userMessage:'浏览器无法创建记录，请改用支持 Web Crypto 的新版浏览器，并检查访问地址。'
    });
  }
  const bytes=c.getRandomValues(new Uint8Array(16));
  bytes[6]=(bytes[6]&0x0f)|0x40;
  bytes[8]=(bytes[8]&0x3f)|0x80;
  const hex=Array.from(bytes,value=>value.toString(16).padStart(2,'0')).join('');
  return [hex.slice(0,8),hex.slice(8,12),hex.slice(12,16),hex.slice(16,20),hex.slice(20)].join('-');
}
export const now = () => new Date().toISOString();
export const copy = value => structuredClone(value);
export const starterTypes = {course:'课程作业', club:'社团活动', contest:'竞赛', personal:'个人项目'};
export const types={...starterTypes,internship:'实习经历',research:'科研经历',award:'获奖情况',volunteer:'志愿服务',other:'其他'};
export const examples = {
  research:'整理实验记录，复核样本数据。',award:'参加校级设计比赛，获得二等奖。',volunteer:'协助社区组织图书捐赠活动。',other:'独立维护校友通讯。',
  internship:'在实习期间整理客户反馈，制作每周问题清单。',
  course:'小组做了校园二手交易原型，我负责访谈和页面。',
  club:'负责社团招新推文和报名整理，与同学协作完成现场签到。',
  contest:'和队友参加了建模竞赛，我负责数据清洗和图表。',
  personal:'做了一个记账网页，编写录入和分类统计页面。'
};
export const fields = {name:'姓名', school:'学校', major:'专业', grade:'在读时间或毕业时间', target:'求职方向', contact:'主要联系方式', links:'作品链接',
  phone:'电话',city:'所在城市',degree:'学历',gpa:'绩点',rank:'专业排名',courses:'主修课程',contactType:'联系类型'};
export const sections = {education:'教育背景', internship:'实习经历',projects:'项目经历',entries:'校园经历',awards:'获奖情况',skills:'技能与特长',certificates:'语言与证书',summary:'个人简介',custom:'自定义栏目'};
export const groups={
  contacts:{title:'类型',text:'账号或地址'},
  education:{title:'学校',role:'专业与学历',date:'在读时间',text:'课程、绩点与排名'},
  internship:{title:'单位名称',role:'岗位与部门',date:'起止时间',text:'职责与成果'},
  projects:{title:'项目名称',role:'个人角色',date:'起止时间',link:'项目链接',text:'项目背景、具体工作与成果'},
  awards:{title:'奖项名称',role:'级别或颁发单位',date:'获奖时间',text:'获奖说明'},
  skills:{title:'技能或特长',text:'熟练程度与应用场景'},
  certificates:{title:'语言或证书',role:'等级或成绩',date:'取得时间',text:'补充说明'},
  custom:{title:'条目名称',role:'角色或机构',date:'时间',link:'相关链接',text:'详细内容'}
};
export const row=key=>({id:uid(),...Object.fromEntries(Object.keys(groups[key]).map(k=>[k,'']))});
export function contactLabel(p){
  return p.contactType || (p.contact?.includes('@')?'邮箱':/^[+\d() -]+$/.test(p.contact)?'电话':'联系方式');
}
export const reachable=r=>Boolean(r.profile.contact?.trim() || r.profile.phone?.trim() || r.rows?.contacts?.some(item=>item.text.trim()));
export function normalizeDraft(r){
  r.profile={...emptyProfile(),...r.profile};
  r.titles ||= {};
  r.rows ||= {};
  for(const key of Object.keys(groups))r.rows[key] ||= [];
  for(const key of Object.keys(sections))if(!r.order.includes(key))r.order.push(key);
  return r;
}
export const templates = [
  {id:'clean', name:'简洁单栏', detail:'正文占满整行，适合详述项目过程。', layout:'clean', color:'#164b93', size:14, leading:1.55},
  {id:'columns', name:'信息双栏', detail:'首页左栏展示求职方向和联系方式。', layout:'columns', color:'#284657', size:14, leading:1.55},
  {id:'portfolio', name:'作品优先', detail:'作品链接放在页首，方便直接查看。', layout:'portfolio', color:'#9b4428', size:14, leading:1.6},
  {id:'academic',name:'学术研究',detail:'居中署名，分层呈现研究和出版成果。',layout:'academic',color:'#2c3950',size:14,leading:1.65},
  {id:'technical',name:'技术项目',detail:'项目分段标记，突出技术职责和链接。',layout:'technical',color:'#126450',size:14,leading:1.5},
  {id:'business',name:'极简商务',detail:'姓名与联系信息并排，压缩首屏高度。',layout:'business',color:'#30343b',size:14,leading:1.45}
];
export const emptyProfile = () => Object.fromEntries(Object.keys(fields).map(key => [key,'']));
export const experience = (type='course') => ({id:uid(), type, title:'', raw:'', role:'', tools:'', outcome:'', updated:now()});
export function draft(name='未命名简历', profile=emptyProfile(), entries=[]) {
  return normalizeDraft({id:uid(), name, profile:copy(profile), entries:copy(entries), template:'clean',
    style:{...templates[0]}, order:Object.keys(sections), hidden:[],
    internship:'', summary:'', shapes:[], history:[], updated:now()});
}
export const initial = () => ({schema:1, drafts:[], library:[], custom:[], wizard:null});
export function readStorage(storage) {
  try {
    const raw = storage.getItem('resume-workshop-v2');
    if (!raw) return {data:initial()};
    const data = JSON.parse(raw);
    if (data.schema !== 1 || !['drafts','library','custom'].every(key => Array.isArray(data[key]))) throw Error();
    data.drafts.forEach(normalizeDraft);
    if(data.wizard)data.wizard.profile={...emptyProfile(),...data.wizard.profile};
    return {data};
  } catch {
    return {data:initial(), error:'保存的数据无法读取。本次修改不会覆盖已有数据。'};
  }
}
const prompts={
  internship:['你负责了哪些具体任务？','你使用了哪些工具？','有哪些交付成果？'],
  course:['小组里哪部分作业由你完成？','你用什么方法或工具完成作业？','最后交了什么？例如报告、原型或演示。'],
  club:['筹备或现场执行时，你具体做了什么？','你如何协调人员、宣传或收集反馈？','活动留下了哪些材料，收到了什么反馈？'],
  contest:['比赛中你负责哪一环？','你用了什么方法分析问题或制作作品？','提交了什么作品？有确认的结果也可以写。'],
  personal:['哪些功能或内容是你自己完成的？','你用了什么工具，解决了哪个问题？','做出了什么可展示的成果？']
};
export function questions(entry,includeAnswered=false) {
  const [role,tools,outcome]=prompts[entry.type] || prompts.course;
  return Object.entries({role,tools,outcome})
    .filter(([key]) => {
      if(entry[key].trim())return includeAnswered;
      if(key==='role')return !/(?:我(?:主要|独立)?|^)(负责|完成|设计|编写|组织|制作|整理|开发)/.test(entry.raw);
      if(key==='tools')return !/使用|用过|用[A-Za-z]+|通过.{1,10}(访谈|问卷|测试)/.test(entry.raw);
      return !/(?:交付|提交|产出|完成了).{1,20}(?:报告|原型|作品|视频|文档|网页|记录)/.test(entry.raw);
    });
}
export function organize(entry) {
  const finish = value => value.trim().replace(/[。！？.!?；;]+$/u,'');
  const raw = finish(entry.raw);
  const additions = Object.entries({role:'个人分工',tools:'方法与工具',outcome:'实际产出'})
    .filter(([key]) => finish(entry[key]) && !raw.includes(finish(entry[key])))
    .map(([key,label]) => label + '：' + finish(entry[key]));
  if (!raw && !additions.length) return '';
  return [raw,...additions].filter(Boolean).join('。') + '。';
}
export function resumeEntry(item, text=organize(item)) {
  return {id:uid(), source:item.id, ...(item.importId?{importId:item.importId,sourceFile:item.sourceFile,sourceQuote:item.sourceQuote}:{}), title:item.title.trim() || types[item.type], text, raw:item.raw, confirmed:true};
}
export function snapshot(resume, note='') {
  const {history, ...draftContent} = resume;
  const content=copy(draftContent);
  return {id:uid(), at:now(), note, content};
}
// Only pair unique candidates. Ambiguous records stay separate until explicitly paired.
const cleanKey=value=>String(value||'').normalize('NFKC').toLowerCase().replace(/\s+/g,'');
function alignRows(left,right,key,manual={}){
  const pairs=new Map(),taken=new Set();
  function match(by){
    const index=list=>{
      const map=new Map();
      for(const item of list){
        const k=by(item);
        if(k)map.set(k,map.has(k)?null:item);
      }
      return map;
    };
    const a=index(left.filter(x=>!pairs.has(x))),b=index(right.filter(x=>!taken.has(x)));
    for(const [k,x] of a)if(x&&b.get(k)){pairs.set(x,b.get(k));taken.add(b.get(k));}
  }
  match(x=>x.id);
  for(const x of left){
    const y=right.find(y=>y.id===manual[key+':'+x.id]);
    if(y&&!taken.has(y)&&!pairs.has(x)){pairs.set(x,y);taken.add(y);}
  }
  match(x=>x.source);
  match(x=>x.title&&cleanKey(x.title)+'|'+cleanKey(x.date));
  match(x=>cleanKey(x.text));
  if(key==='shapes')match(x=>[x.type,x.page,x.x,x.y].join('/'));
  return [...left.map(x=>[x,pairs.get(x)]),...right.filter(y=>!taken.has(y)).map(y=>[null,y])];
}
export function differences(before,after,manual={}){
  const rows=[],candidates=[];
  const add=(section,label,a='',b='',kind='正文')=>{
    const left=String(a??''),right=String(b??'');
    if(left!==right)rows.push({section,label,left,right,kind});
  };
  add('简历名称','简历名称',before.name,after.name);
  for(const [k,label] of Object.entries(fields))
    add(['school','major','grade','degree','gpa','rank','courses'].includes(k)?'教育背景':'基本资料',label,before.profile[k],after.profile[k]);
  for(const k of ['summary','internship'])add(sections[k],sections[k],before[k],after[k]);
  for(const [key,columns] of Object.entries({...groups,entries:{title:'名称',date:'时间',text:'正文'},shapes:{text:'文字'}})){
    const items=r=>key==='shapes'?r.shapes:sectionItems(r,key);
    const a=items(before),b=items(after),pairs=alignRows(a,b,key,manual);
    const title=sections[key]||(key==='shapes'?'图形':'联系方式');
    const added=pairs.filter(([l])=>!l).map(([,r])=>r);
    const ordered=pairs.filter(([l,r])=>l&&r).map(([,r])=>r);
    const shared=new Set(ordered),sorted=b.filter(r=>shared.has(r));
    for(const [l,r] of pairs){
      const prefix=title+' '+(l?a.indexOf(l)+1:b.indexOf(r)+1)+' · ';
      const field=(name,fn,kind)=>add(title,prefix+name,l?fn(l):'',r?fn(r):'',kind);
      if(!l||!r)field('条目',()=>l?'移除':'新增','状态');
      if(l&&!r&&added.length&&key!=='shapes'){
        const possible=added.filter(v=>cleanKey(v.title)&&cleanKey(v.title)===cleanKey(l.title)||similarMaterials({...l,title:'',raw:l.text||''},[{...v,title:'',raw:v.text||''}]).length);
        if(possible.length)candidates.push({key:key+':'+l.id,label:prefix+(l.title||l.text||'').slice(0,40),possible});
      }
      if(l&&r&&ordered.indexOf(r)!==sorted.indexOf(r))add(title,prefix+'位置',a.indexOf(l)+1,b.indexOf(r)+1,'排版');
      for(const [k,label] of Object.entries(columns))field(label,item=>item[k]);
      if(l&&r){
        if(l.source!==r.source)field('资料来源',x=>!x.source?'独立内容':x===l?'原关联资料':'新关联资料','关联');
        if(l.confirmed!==r.confirmed)field('核对',x=>x.confirmed===false?'待核对':x.confirmed?'已确认':'无需核对','状态');
        for(const [k,label] of Object.entries({sourceFile:'来源文件',sourceQuote:'原文证据',raw:'资料原文'}))field(label,x=>x[k],'关联');
      }
      if(key==='shapes'){
        field('图形类型',x=>({rect:'矩形',image:'图片',line:'线条',text:'文本'})[x.type],'排版');
        field('页码与坐标',x=>`第 ${x.page} 页 · (${x.x}, ${x.y})`,'排版');
        field('尺寸',x=>x.w+' × '+x.h,'排版');
        if(l&&r&&l.src!==r.src)field('图片',x=>!x.src?'无':x===l?'原图':'替换图片','排版');
      }
    }
  }
  for(const [key,label] of [['order','栏目顺序'],['hidden','隐藏栏目']]){
    const format=r=>r[key].map(k=>sections[k]).join(' → ');
    add('模块设置',label,format(before),format(after),'排版');
  }
  for(const k of Object.keys(sections))add('模块设置',sections[k]+'标题',before.titles?.[k],after.titles?.[k],'排版');
  for(const [k,label] of Object.entries({name:'模板',color:'主题色',size:'字号',leading:'行距',layout:'版式'}))
    add('模板与版式',label,before.style[k],after.style[k],'排版');
  for(const [k,label] of Object.entries({text:'岗位描述',score:'覆盖率',matched:'已覆盖',missing:'未覆盖',source:'分析依据'}))
    add('岗位匹配',label,before.match?.[k],after.match?.[k],'状态');
  return {rows,candidates,sections:[...new Set(rows.map(row=>row.section))]};
}
export const changedSections=(a,b)=>differences(a,b).sections;
export function restore(resume, version,{name=false,job=false}={}) {
  const restored=copy(version.content);
  restored.parentId=resume.parentId;
  if(!name)restored.name=resume.name;
  if(!job){
    restored.profile.target=resume.profile.target;
    restored.match=copy(resume.match??null);
  }
  return normalizeDraft({...restored, archived:resume.archived, id:resume.id, history:[snapshot(resume,'恢复前的当前稿'),...resume.history], updated:now()});
}
export function duplicate(resume, name) {
  const {history,...content}=resume;
  return {...copy(content), id:uid(), parentId:resume.id, name, archived:false, history:[], updated:now()};
}
export function importTemplate(input) {
  if (!input || input.schema !== 1 || typeof input.name !== 'string' || !input.name.trim() || input.name.length > 50 ||
      !templates.some(item => item.layout === input.layout) || !/^#[\da-f]{6}$/i.test(input.color) ||
      !Number.isFinite(input.size) || input.size < 10 || input.size > 22 ||
      !Number.isFinite(input.leading) || input.leading < 1.15 || input.leading > 2.2) {
    throw Error('模板格式有误。请下载模板示例并检查名称、版式、颜色、字号和行距。');
  }
  const {name,layout,color,size,leading} = input;
  return {id:uid(),name:name.trim(),layout,color,size,leading,detail:'自定义模板'};
}
export const dateLabel = date => new Intl.DateTimeFormat('zh-CN',{dateStyle:'medium',timeStyle:'short'}).format(new Date(date));

export function editState(r,rename=false){
  if(rename)return {name:r.name};
  const {id,history,archived,name,match,parentId,updated,...body}=r;
  return copy(body);
}
export function uniqueName(name,drafts){
  const base=name.trim()||'未命名简历';
  const names=new Set(drafts.map(d=>d.name.trim()));
  let next=base;
  for(let i=2;names.has(next);i++)next=base+'（'+i+'）';
  return next;
}
export const destinations={internship:'实习经历',projects:'项目经历',entries:'校园经历',awards:'获奖情况',custom:'自定义栏目',certificates:'语言与证书',skills:'技能与特长'};
const defaults={course:'projects',personal:'projects',contest:'projects',club:'entries',internship:'internship',research:'custom',award:'awards',volunteer:'entries',other:'custom'};
export function destination(item){
  return Object.hasOwn(destinations,item.destination)?item.destination:defaults[item.type]||'entries';
}
export const sectionItems=(r,key)=>key==='entries'?r.entries:r.rows?.[key]||[];
export function materialItems(r,source){
  if(!r)return [];
  return Object.keys(destinations).flatMap(key=>sectionItems(r,key)
    .filter(e=>!source||e.source===source).map(item=>({key,item})));
}
export function makeMaterial(item,key=destination(item),{text,confirmed=false,independent=false,previous}={}){
  const structured=key!=='entries'&&Object.hasOwn(groups[key],'role');
  const body=text??organize(structured?{...item,role:''}:item);
  const fresh=resumeEntry(item,body);
  if(item.detached||independent)delete fresh.source;
  if(key==='entries')return {...fresh,id:previous?.id||fresh.id,confirmed,...(item.date?{date:item.date}:{})};
  const result={...row(key),...previous,...fresh,id:previous?.id||fresh.id,confirmed};
  if(structured)result.role=item.role||'';
  if('date' in result)result.date=item.date??previous?.date??'';
  return result;
}
export function insertMaterial(r,item,key=destination(item),options={}){
  const entry=makeMaterial(item,key,options);
  if(key==='custom'&&item.type==='research'&&!r.rows.custom.length&&!r.titles.custom)r.titles.custom='科研经历';
  sectionItems(r,key).push(entry);
  return entry;
}
export function naming(r,list,fallback=''){
  const suggested=[r.profile.name,r.profile.target].filter(v=>v?.trim()).join(' · ');
  r.name=uniqueName(fallback?(suggested||fallback):r.name,list);
  return r;
}
export const needsReview=e=>e.confirmed===false&&[e.title,e.text,e.role,e.date,e.link].some(v=>v?.trim());
export function pendingEntries(r){
  return materialItems(r).filter(({item,key})=>!r.hidden.includes(key)&&needsReview(item)).map(({item,key})=>({...item,key}));
}
export function exportDraft(r){
  const copyDraft={...r,history:[],match:undefined,rows:{...r.rows}};
  for(const key of Object.keys(destinations)){
    const list=r.hidden.includes(key)?[]:sectionItems(r,key).filter(e=>e.confirmed!==false||needsReview(e));
    if(key==='entries')copyDraft.entries=list;
    else copyDraft.rows[key]=list;
  }
  return copyDraft;
}
export function deliveryChecks(resume,layout={warnings:[]}){

  const issues=[];
  const add=(key,message,action,required=true)=>issues.push({key,message,action,required});
  if(!resume.profile.name.trim())add('name','请填写姓名。','填写姓名');
  if(!reachable(resume))add('contact','请填写联系方式。','填写联系方式');
  for(const [key,title] of Object.entries(destinations)){
    const count=sectionItems(resume,key).filter(needsReview).length;
    if(!count)continue;
    const name=resume.titles?.[key]||title;
    if(resume.hidden.includes(key))add(key,'隐藏的'+name+'仍有待核对内容，不影响本次导出。','查看隐藏经历',false);
    else add(key,name+'有 '+count+' 段尚未确认。','核对经历');
  }
  for(const warning of layout.warnings){
    if(warning.includes('图形'))add('shapes',warning,'调整图形',!warning.includes('可能遮挡正文'));
    else if(warning.includes('首页资料'))add('name',warning,'检查基本资料');
    else add('layout',warning,'调整版式');
  }
  if(!resume.profile.target.trim())add('target','未填写求职方向。','填写求职方向',false);
  if(!resume.hidden.includes('education')&&!resume.profile.school.trim()&&!resume.rows.education.some(row=>row.title?.trim()))
    add('education','教育背景缺少学校。','补充教育背景',false);
  if(!['internship','projects','entries'].some(key=>!resume.hidden.includes(key)&&
    (key==='entries'?resume.entries.some(e=>e.text.trim()):resume.rows[key].some(item=>item.text?.trim())||key==='internship'&&resume.internship.trim())))
    add(['projects','entries','internship'].find(key=>!resume.hidden.includes(key))||'layout','还没有展示具体的项目、校园或实习经历。','补充经历',false);
  if(!resume.hidden.includes('skills')&&!resume.rows.skills.some(row=>row.title?.trim()||row.text?.trim()))
    add('skills','还没有列出技能和特长。','整理专业技能',false);
  return issues;
}

export function similarMaterials(item,items){
  const clean=s=>s.toLowerCase().replace(/[\s\p{P}]/gu,'').slice(0,600);
  const title=clean(item.title),text=clean(item.raw);
  if(text.length<8&&title.length<4)return [];
  const grams=t=>new Set(Array.from({length:Math.max(0,t.length-2)},(_,i)=>t.slice(i,i+3)));
  const base=grams(text);
  return items.filter(other=>{
    if(other.id===item.id)return false;
    if(title.length>=4&&clean(other.title)===title)return true;
    if(text.length<8)return false;
    const next=grams(clean(other.raw));
    let overlap=0;
    for(const g of next)if(base.has(g))overlap++;
    return 2*overlap/(base.size+next.size)>=.78;
  }).slice(0,3);
}
