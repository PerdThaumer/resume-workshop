import {now,duplicate,sections} from './model.js';
import {contentBlocks} from './preview.js';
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
  {label:'SQL',terms:['sql']},{label:'MySQL',terms:['mysql']},{label:'PostgreSQL',terms:['postgresql','postgres']},{label:'Python',terms:['python']},{label:'Java',terms:['java']},
  {label:'JavaScript',terms:['javascript','js']},{label:'TypeScript',terms:['typescript','ts']},{label:'React',terms:['react']},{label:'Vue',terms:['vue']},
  {label:'Node.js',terms:['node.js','nodejs','node']},{label:'HTML',terms:['html']},{label:'CSS',terms:['css']},{label:'Git',terms:['git']},{label:'GitHub',terms:['github']},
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
  {label:'Pandas',terms:['pandas']},{label:'NumPy',terms:['numpy']},{label:'Matplotlib',terms:['matplotlib']}
];
const escapeRegExp=value=>String(value).replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
const isAsciiTerm=value=>/^[\x20-\x7e]+$/.test(value);
function countTerm(text,term) {
  const pattern=isAsciiTerm(term)
    ?new RegExp(`(?<![a-z0-9])${escapeRegExp(term)}(?![a-z0-9])`,'gi')
    :new RegExp(escapeRegExp(term),'gi');
  return (text.match(pattern)||[]).length;
}
export function evidenceBlocks(resume){
  return contentBlocks(resume).map(b=>({
    key:b.key,id:b.id,
    text:[b.title,b.role,b.text,b.link].filter(Boolean).join(' · ').trim()
  })).filter(b=>b.text);
}
export function visibleResumeText(resume){
  return evidenceBlocks(resume).map(b=>b.text).join('\n');
}
export const ruleVersion=3;
const related={TypeScript:['JavaScript'],JavaScript:['TypeScript'],Git:['GitHub'],GitHub:['Git'],
  SQL:['MySQL','PostgreSQL'],MySQL:['SQL','PostgreSQL'],PostgreSQL:['SQL','MySQL']};
const aliases=term=>keywordGroups.find(g=>g.label===term)?.terms||[term];
const negative=/从未|没有(?:学|用|使|掌握|接触|实践|相关|经验|做)|尚未|未曾|未接触|未使用|不(?:会|熟悉|掌握|懂|了解|具备|擅长)|零基础|\b(?:never|no|not|without)\b/i;
const learning=/正在学|还在学|在学|自学|初学|入门|学习中|计划学|准备学|略懂|了解过|\blearning\b/i;
function polarity(text,start,length){
  const before=text.slice(Math.max(0,start-96),start).split(/[。；;！!\n·]|但是|不过|但|而我|也能|然而|而是|后来|现已|目前已|\bbut\b/i).pop();
  const after=text.slice(start+length,start+length+30).trimStart();
  // Commas in a skill list inherit the verb. A new predicate starts a fresh scope.
  const parts=before.split(/[，,]/);
  const scope=parts.reduce((prior,part)=>/(熟练|掌握|精通|擅长|使用|会用|能够|正在|负责|独立|开发|熟悉|熟知|计划)/.test(part)?part:prior+' '+part,'');
  if(negative.test(scope)||/^(?:我|还|暂时|目前|并)?(?:没(?:有)?(?:学|用|掌握|接触)|尚未|不会|不熟悉|不懂|未掌握|零基础|无经验)/.test(after))return '否定表述';
  if(learning.test(scope)||/^(?:还在学|正在学|学习中|自学|入门|初学)/.test(after))return '学习中';
  if(/(?:没有|没用过|并非|不太|尚缺|只听过|不确定|未学|没学)/.test(scope)||/^(?:经验不足|仅限理论|不太|待学习)/.test(after))return '需要核对';
  return '已提及';
}
function occurrences(text,term){
  const found=[];
  for(const word of aliases(term)){
    const literal=escapeRegExp(word);
    const pattern=isAsciiTerm(word)?'(?<![a-z0-9])'+literal+'(?![a-z0-9])':literal;
    for(const m of text.matchAll(new RegExp(pattern,'gi'))){
      const state=polarity(text,m.index,word.length);
      found.push({pos:m.index,state});
    }
  }
  return found;
}
export function evidenceFor(resume,terms){
  const blocks=evidenceBlocks(resume);
  return terms.map(term=>{
    const hits=[];
    for(const b of blocks){
      const direct=occurrences(b.text,term);
      const matches=direct.length?direct:(related[term]||[]).flatMap(other=>occurrences(b.text,other)
        .filter(v=>v.state==='已提及').map(v=>({...v,state:'相关技能'})));
      for(const {pos,state} of matches){
        if(hits.some(h=>h.block===b&&h.state===state))continue;
        const start=Math.max(0,pos-32);
        hits.push({block:b,key:b.key,id:b.id,label:sections[b.key],state,
          practice:['projects','internship','entries'].includes(b.key),
          quote:(start?'…':'')+b.text.slice(start,start+100)+(b.text.length>start+100?'…':'')});
      }
    }
    const has=state=>hits.some(h=>h.state===state);
    const state=has('否定表述')?(has('已提及')?'表述冲突':'否定表述'):
      has('已提及')?'已提及':has('学习中')?'学习中':has('需要核对')?'需要核对':has('相关技能')?'相关技能':'未提及';
    return {term,state,hits};
  });
}
// Separate literal coverage from requirement groups. Unverifiable constraints never earn credit.
export function evaluateRequirements(jd,evidence){
  const ordered=evidence.map(e=>{
    const hits=aliases(e.term).flatMap(word=>occurrences(jd,word).map(h=>({...h,end:h.pos+word.length})));
    const hit=hits.sort((a,b)=>a.pos-b.pos||b.end-a.end)[0];
    return {...hit,...e};
  }).filter(e=>e.pos!=null).sort((a,b)=>a.pos-b.pos);
  const groups=[];
  for(const e of ordered){
    const prev=groups.at(-1);
    const between=prev?jd.slice(prev.end,e.pos).trim():'';
    if(prev&&/^(或|或者|或是|任选其一|or)$/i.test(between)){
      prev.items.push(e);prev.end=e.end;prev.kind='任选';continue;
    }
    const clause=jd.slice(0,e.pos).split(/[\n。；;，,]/).pop()+jd.slice(e.pos).split(/[\n。；;，,]/)[0];
    const kind=/优先|加分|preferred|nice to have/i.test(clause)?'加分':/必须|必备|至少|要求|must|required/i.test(clause)?'必需':'一般';
    groups.push({items:[e],end:e.end,kind,optional:kind==='加分'});
  }
  const requirements=groups.map(({items,kind,optional})=>{
    const direct=items.filter(e=>e.state==='已提及');
    const practice=direct.some(e=>e.hits.some(h=>h.practice&&h.state==='已提及'));
    const partial=items.some(e=>e.state==='相关技能');
    return {label:items.map(e=>e.term).join(' 或 '),kind,optional,practice,
      state:direct.length?'已体现':partial?'相关技能':items.find(e=>e.state!=='未提及')?.state||'未提及'};
  });
  for(const clause of jd.split(/[，,；;。\n]/).filter(x=>/年(?:以上|及以上|经验|工作|相关)|[一二三四五六七八九十\d]+年|学历|本科|硕士|博士|资格证|大专/.test(x))){
    requirements.push({label:clause.trim().slice(0,120),kind:'资格与年限',state:'需要核对',manual:true});
  }
  const core=requirements.filter(x=>!x.optional&&!x.manual);
  const met=core.filter(x=>x.state==='已体现').length;
  const partial=core.filter(x=>x.state==='相关技能').length;
  return {requirements,met,partial,total:core.length,practice:core.filter(x=>x.practice).length,
    fulfillment:core.length?Math.round((met+.5*partial)*100/core.length):null};
}
export function analyzeJobDescription(jobDescription,resume) {
  const jd=String(jobDescription||'').trim();
  if(!jd)throw Error('请先粘贴岗位描述。');
  const lower=jd.toLowerCase().replace(/(?:\d+|[一二三四五六七八九十]+)年(?:及?以上)?(?:相关)?(?:工作)?经验|本科及以上|学历要求|硕士|本科|博士|大专/g,' ');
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
    if(/^(or|and|must|required|preferred)$/i.test(token)||token.length<2||jobStopWords.has(token)||coveredTerms.has(token))continue;
    if([...coveredTerms].some(term=>term.includes(token)))continue;
    counts.set(token,(counts.get(token)||0)+1);
  }
  for(const [term,count] of [...counts.entries()].sort((a,b)=>b[1]-a[1]).slice(0,5)){
    keywords.set(term,{term,terms:[term],count,weight:1+Math.min(1.5,count*.25)});
  }
  try {
    const segmenter=new Intl.Segmenter('zh-CN',{granularity:'word'});
    const segmented=new Map();
    for(const part of segmenter.segment(lower)){
      if(!part.isWordLike)continue;
      const term=part.segment.trim().toLowerCase();
      if(term.length<2||/^\d+$/.test(term)||jobStopWords.has(term))continue;
      if(keywords.has(term)||/^(?:必须|必备|任选|至少|或者|加分项|优先考虑|掌握|经验|年以上|及以上|相关|or|and|must|required|preferred)$/i.test(term))continue;
      if([...keywords.values()].some(keyword=>keyword.term.toLowerCase().includes(term)||keyword.terms.some(item=>item.includes(term))))continue;
      segmented.set(term,(segmented.get(term)||0)+1);
    }
    for(const [term,count] of [...segmented.entries()].sort((a,b)=>b[1]-a[1]).slice(0,5)){
      keywords.set(term,{term,terms:[term],count,weight:.6+Math.min(1,count*.2)});
    }
  } catch {}
  const list=[...keywords.values()].slice(0,20);
  if(!list.length&&!evaluateRequirements(jd,[]).requirements.length)throw Error('没有从岗位描述中识别出可匹配的关键词。');
  const text=visibleResumeText(resume);
  const evidence=evidenceFor(resume,list.map(k=>k.term));
  let matchedWeight=0,totalWeight=0;
  const matched=[],missing=[];
  for(const keyword of list){
    const hit=evidence.find(e=>e.term===keyword.term).state==='已提及';
    keyword.matched=hit;
    totalWeight+=keyword.weight;
    if(hit){matchedWeight+=keyword.weight;matched.push(keyword.term);}
    else missing.push(keyword.term);
  }
  const score=Math.round((matchedWeight/Math.max(.0001,totalWeight))*100);
  return {
    ...evaluateRequirements(jd,evidence),ruleVersion,text:jd,score,assessable:!!text&&!!list.length,label:!text?'暂无法评估':score>=75?'覆盖较高':score>=50?'覆盖中等':'覆盖较低',
    matched,missing,keywords:list.map(({term,count,weight,matched:hit})=>({term,count,weight,matched:hit})),
    at:now()
  };
}

// Only re-order existing evidence. Never turn unmet requirements into claimed skills.
export function jobCopy(source,jd,target,prioritize=true){
  const title=target.trim();
  if(!title)throw Error('请填写投递岗位。');
  const copy=duplicate(source,title+' · 投递版');
  copy.profile.target=title;
  const analysis=analyzeJobDescription(jd,copy);
  if(prioritize){
    const score=item=>{
      const text=[item.title,item.role,item.text,item.link].filter(Boolean).join(' ');
      return analysis.keywords.reduce((total,k)=>{
        const hits=occurrences(text,k.term);
        return total+(hits.some(h=>h.state==='已提及')&&!hits.some(h=>h.state==='否定表述')?k.weight:0);
      },0);
    };
    for(const section of ['entries','projects','internship','skills']){
      if(copy.hidden.includes(section))continue;
      const items=section==='entries'?copy.entries:copy.rows[section];
      const scores=new Map(items.map(item=>[item,score(item)]));
      items.sort((a,b)=>scores.get(b)-scores.get(a));
    }
  }
  copy.match={...analysis,source:visibleResumeText(copy)};
  return copy;
}
