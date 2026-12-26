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
export const types={...starterTypes,internship:'实习经历'};
export const examples = {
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
export function changedSections(current,previous){
  const groups={
    '简历名称':['name'],'基本资料':['profile'],'校园经历':['entries'],'实习经历':['internship'],
    '个人简介':['summary'],'详细条目':['rows'],'模块设置':['order','hidden','titles'],'模板与版式':['style'],'图形':['shapes']
  };
  return Object.keys(groups).filter(label=>groups[label].some(key=>
    JSON.stringify(current[key])!==JSON.stringify(previous[key])));
}
export function restore(resume, version) {
  return normalizeDraft({...copy(version.content), archived:resume.archived, id:resume.id, history:[snapshot(resume,'恢复前的当前稿'),...resume.history], updated:now()});
}
export function duplicate(resume, name) {
  const {history,...content}=resume;
  return {...copy(content), id:uid(), name, archived:false, history:[], updated:now()};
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
