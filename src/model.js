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
export const copy = value => {
  if (typeof structuredClone==='function') return structuredClone(value);
  if (value===undefined) return undefined;
  return JSON.parse(JSON.stringify(value));
};
export const types = {course:'课程作业', club:'社团活动', contest:'竞赛', personal:'个人项目'};
export const examples = {
  course:'小组做了校园二手交易原型，我负责访谈和页面。',
  club:'负责社团招新推文和报名整理，与同学协作完成现场签到。',
  contest:'和队友参加了建模竞赛，我负责数据清洗和图表。',
  personal:'做了一个记账网页，编写录入和分类统计页面。'
};
export const fields = {name:'姓名', school:'学校', major:'专业', grade:'年级或预计毕业时间', target:'求职方向', contact:'联系方式', links:'作品链接'};
export const sections = {education:'教育背景', entries:'校园经历', internship:'实习经历', skills:'专业技能', awards:'证书奖项', custom:'自定义模块', summary:'个人简介'};
export const sectionOrder = Object.keys(sections);
export const templates = [
  {id:'clean', name:'简洁单栏', detail:'适合第一次投递，阅读顺序清晰。', layout:'clean', color:'#164b93', size:14, leading:1.55},
  {id:'columns', name:'信息双栏', detail:'左侧集中展示姓名与联系方式。', layout:'columns', color:'#284657', size:14, leading:1.55},
  {id:'portfolio', name:'作品优先', detail:'优先展示作品链接和项目经历。', layout:'portfolio', color:'#9b4428', size:14, leading:1.6}
];
export const emptyProfile = () => Object.fromEntries(Object.keys(fields).map(key => [key,'']));
export const experience = (type='course') => ({id:uid(), type, title:'', raw:'', role:'', tools:'', outcome:'', updated:now()});
export function draft(name='未命名简历', profile=emptyProfile(), entries=[]) {
  return {id:uid(), name, profile:copy(profile), entries:copy(entries), template:'clean',
    style:{...templates[0]}, order:[...sectionOrder], hidden:[],
    internships:[], skills:[], awards:[], customSections:[],
    summary:'', shapes:[], history:[], updated:now()};
}
export const initial = () => ({schema:1, drafts:[], library:[], custom:[], wizard:null});
function stringList(value) {
  if (Array.isArray(value)) return value.map(item=>String(item).trim()).filter(Boolean);
  if (typeof value === 'string') return value.split(/\r?\n|、|；|;/).map(item=>item.trim()).filter(Boolean);
  return [];
}
export function normalizeDraft(draft) {
  if (!draft || typeof draft !== 'object') return draft;
  draft.entries=Array.isArray(draft.entries)?draft.entries:[];
  const legacy=typeof draft.internship==='string'?draft.internship.trim():'';
  const internships=Array.isArray(draft.internships)?draft.internships:[];
  if (legacy && !internships.some(item=>String(item.text||'').trim()===legacy)) {
    internships.push({id:uid(),organization:'',role:'',start:'',end:'',text:legacy,sourceFile:'',sourceQuote:''});
  }
  draft.internships=internships.map(item=>({
    id:item.id||uid(),organization:item.organization||'',role:item.role||'',
    start:item.start||'',end:item.end||'',text:item.text||'',sourceFile:item.sourceFile||'',sourceQuote:item.sourceQuote||''
  })).filter(item=>[item.organization,item.role,item.start,item.end,item.text].some(Boolean));
  delete draft.internship;
  draft.skills=stringList(draft.skills);
  draft.awards=stringList(draft.awards);
  draft.customSections=(Array.isArray(draft.customSections)?draft.customSections:[]).map(item=>({
    id:item.id||uid(),title:String(item.title||''),text:String(item.text||'')
  })).filter(item=>item.title.trim()||item.text.trim());
  const existing=Array.isArray(draft.order)?draft.order.filter((key,index,list)=>sectionOrder.includes(key)&&list.indexOf(key)===index):[];
  for (const key of sectionOrder) {
    if (existing.includes(key)) continue;
    const summary=existing.indexOf('summary');
    existing.splice(key==='summary'?existing.length:(summary>=0?summary:existing.length),0,key);
  }
  draft.order=existing;
  draft.hidden=[...new Set((Array.isArray(draft.hidden)?draft.hidden:[]).filter(key=>sectionOrder.includes(key)))];
  return draft;
}
export function normalizeWorkspace(data) {
  if (data && Array.isArray(data.drafts)) data.drafts.forEach(normalizeDraft);
  return data;
}
export function readStorage(storage) {
  try {
    const raw = storage.getItem('resume-workshop-v1');
    if (!raw) return {data:initial()};
    const data = JSON.parse(raw);
    if (data.schema !== 1 || !['drafts','library','custom'].every(key => Array.isArray(data[key]))) throw Error();
    return {data:normalizeWorkspace(data)};
  } catch {
    return {data:initial(), error:'保存的数据无法读取。本次修改不会覆盖已有数据。'};
  }
}
const prompts={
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
  return {id:uid(), source:item.id, type:item.type, title:item.title.trim() || types[item.type], text, raw:item.raw,
    organization:item.organization||'', role:item.role||'', start:item.start||'', end:item.end||'',
    sourceFile:item.sourceFile||'', sourceQuote:item.sourceQuote||'', confirmed:true};
}
export function snapshot(resume, note='') {
  const {history, ...draftContent} = resume;
  const content=copy(draftContent);
  return {id:uid(), at:now(), note, content};
}
export function changedSections(current,previous){
  const groups={
    '简历名称':['name'],'基本资料':['profile'],'校园经历':['entries'],'实习经历':['internships'],
    '专业技能':['skills'],'证书奖项':['awards'],'自定义模块':['customSections'],
    '岗位匹配':['lastMatch'],'个人简介':['summary'],'模块设置':['order','hidden'],'模板与版式':['style'],'图形':['shapes']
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

const jobStopWords=new Set([
  '负责','优先','熟悉','熟练','掌握','具备','能力','经验','工作','岗位','职责','要求','相关','以上','以及','或者','能够','良好','团队','沟通','我们','你们','公司','职位','任职','招聘','本科','硕士','博士','学历','专业','毕业','应届','全职','实习','即可','加分','良好','较强','优秀','扎实','一定','需要','进行','参与','完成','推动','支持','协助','根据','通过','使用','具有','善于','乐于','愿意','学习','发展','成长','机会','福利','薪资','地址','时间','邮箱','联系','方式','简历','投递','包括','其他','以下','方面','方向','领域','岗位职责','任职要求','工作内容','职位描述','岗位描述'
]);
const keywordGroups=[
  {label:'Figma',terms:['figma']},{label:'Axure',terms:['axure']},{label:'Sketch',terms:['sketch']},{label:'墨刀',terms:['墨刀']},
  {label:'Photoshop',terms:['photoshop','adobe photoshop']},{label:'Illustrator',terms:['illustrator','adobe illustrator']},
  {label:'原型设计',terms:['原型设计','交互原型','原型']},{label:'交互设计',terms:['交互设计','交互']},
  {label:'用户研究',terms:['用户研究','用户调研','用户访谈','访谈']},{label:'问卷设计',terms:['问卷设计','问卷调查','问卷']},
  {label:'需求分析',terms:['需求分析','需求调研','需求梳理']},{label:'竞品分析',terms:['竞品分析','竞品调研','竞品']},
  {label:'数据分析',terms:['数据分析','数据清洗','统计分析']},{label:'数据可视化',terms:['数据可视化','可视化']},
  {label:'SQL',terms:['sql','mysql','postgresql']},{label:'Python',terms:['python']},{label:'Java',terms:['java']},
  {label:'JavaScript',terms:['javascript','js','typescript','ts']},{label:'React',terms:['react']},{label:'Vue',terms:['vue']},
  {label:'Node.js',terms:['node.js','nodejs','node']},{label:'HTML/CSS',terms:['html','css']},{label:'Git',terms:['git','github']},
  {label:'Linux',terms:['linux']},{label:'Excel',terms:['excel']},{label:'PowerPoint',terms:['powerpoint','ppt']},
  {label:'Tableau',terms:['tableau']},{label:'SPSS',terms:['spss']},{label:'机器学习',terms:['机器学习','machine learning']},
  {label:'深度学习',terms:['深度学习','deep learning']},{label:'PyTorch',terms:['pytorch']},{label:'TensorFlow',terms:['tensorflow']},
  {label:'产品经理',terms:['产品经理','产品助理','产品实习']},{label:'产品设计',terms:['产品设计']},
  {label:'项目管理',terms:['项目管理','project management']},{label:'敏捷开发',terms:['敏捷开发','敏捷','scrum','agile']},
  {label:'沟通能力',terms:['沟通能力','沟通']},{label:'团队协作',terms:['团队协作','团队合作']},
  {label:'文档撰写',terms:['文档撰写','文档编写','撰写文档']},{label:'活动策划',terms:['活动策划','活动执行']},
  {label:'新媒体运营',terms:['新媒体运营','新媒体','公众号','小红书','抖音']},{label:'内容运营',terms:['内容运营','内容策划']},
  {label:'用户运营',terms:['用户运营','社群运营']},{label:'市场营销',terms:['市场营销','市场推广']},
  {label:'英语',terms:['英语','english','cet-4','cet-6','cet4','cet6','四级','六级']},
  {label:'数据分析工具',terms:['pandas','numpy','matplotlib']}
];
const escapeRegExp=value=>String(value).replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
const isAsciiTerm=value=>/^[\x20-\x7e]+$/.test(value);
function countTerm(text,term) {
  const pattern=isAsciiTerm(term)
    ?new RegExp(`(?<![a-z0-9])${escapeRegExp(term)}(?![a-z0-9])`,'gi')
    :new RegExp(escapeRegExp(term),'gi');
  return (text.match(pattern)||[]).length;
}
function termInText(text,term) {
  return countTerm(text,term)>0;
}
function visibleResumeText(resume) {
  const parts=[];
  const profile=resume.profile||{};
  parts.push(profile.target,profile.school,profile.major,profile.grade,profile.name);
  const allowed=resume.order||sectionOrder;
  for(const key of allowed){
    if(resume.hidden?.includes(key))continue;
    if(key==='entry'||key==='entries'){
      for(const item of resume.entries||[])parts.push(item.title,item.organization,item.role,item.text);
    } else if(key==='internship'){
      for(const item of resume.internships||[])parts.push(item.organization,item.role,item.start,item.end,item.text);
    } else if(key==='skills') parts.push(...(resume.skills||[]));
    else if(key==='awards') parts.push(...(resume.awards||[]));
    else if(key==='custom') for(const item of resume.customSections||[])parts.push(item.title,item.text);
    else if(key==='summary') parts.push(resume.summary);
  }
  return parts.filter(Boolean).join('\n').toLowerCase();
}
export function analyzeJobDescription(jobDescription,resume) {
  const jd=String(jobDescription||'').trim();
  if(!jd)throw Error('请先粘贴岗位描述。');
  const lower=jd.toLowerCase();
  const keywords=new Map();
  const coveredTerms=new Set();
  for(const group of keywordGroups){
    let count=0;
    for(const term of group.terms){
      coveredTerms.add(term.toLowerCase());
      count=Math.max(count,countTerm(lower,term));
    }
    if(count){
      keywords.set(group.label.toLowerCase(),{
        term:group.label,terms:[...group.terms],count,weight:1.4+Math.min(2,count*.25)
      });
    }
  }
  const english=[...lower.matchAll(/[a-z][a-z0-9+#.]{1,}/g)].map(match=>match[0].replace(/\.+$/,''));
  const counts=new Map();
  for(const token of english){
    if(token.length<2||jobStopWords.has(token)||coveredTerms.has(token))continue;
    if([...coveredTerms].some(term=>term.includes(token)))continue;
    counts.set(token,(counts.get(token)||0)+1);
  }
  for(const [term,count] of [...counts.entries()].sort((a,b)=>b[1]-a[1]).slice(0,5)){
    keywords.set(term,{term,terms:[term],count,weight:1+Math.min(1.5,count*.25)});
  }
  try {
    const segmenter=new Intl.Segmenter('zh-CN',{granularity:'word'});
    const segmented=new Map();
    for(const part of segmenter.segment(jd)){
      if(!part.isWordLike)continue;
      const term=part.segment.trim().toLowerCase();
      if(term.length<2||/^\d+$/.test(term)||jobStopWords.has(term))continue;
      if(keywords.has(term))continue;
      if([...keywords.values()].some(keyword=>keyword.term.toLowerCase().includes(term)||keyword.terms.some(item=>item.includes(term))))continue;
      segmented.set(term,(segmented.get(term)||0)+1);
    }
    for(const [term,count] of [...segmented.entries()].sort((a,b)=>b[1]-a[1]).slice(0,5)){
      keywords.set(term,{term,terms:[term],count,weight:.6+Math.min(1,count*.2)});
    }
  } catch {}
  const list=[...keywords.values()].slice(0,20);
  if(!list.length)throw Error('没有从岗位描述中识别出可匹配的关键词。');
  const text=visibleResumeText(resume||{});
  let matchedWeight=0,totalWeight=0;
  const matched=[],missing=[];
  for(const keyword of list){
    const hit=keyword.terms.some(term=>termInText(text,term));
    keyword.matched=hit;
    totalWeight+=keyword.weight;
    if(hit){matchedWeight+=keyword.weight;matched.push(keyword.term);}
    else missing.push(keyword.term);
  }
  const score=Math.round((matchedWeight/Math.max(.0001,totalWeight))*100);
  return {
    text:jd,score,label:score>=75?'匹配度较高':score>=50?'匹配度中等':'匹配度偏低',
    matched,missing,keywords:list.map(({term,count,weight,matched:hit})=>({term,count,weight,matched:hit})),
    at:now()
  };
}
