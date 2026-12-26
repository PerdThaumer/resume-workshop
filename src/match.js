import {now} from './model.js';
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
export function visibleResumeText(resume) {
  return [resume.profile.target,...contentBlocks(resume).flatMap(b=>[b.title,b.role,b.text,b.link,b.date]),
    ...resume.shapes.filter(s=>s.type==='text').map(s=>s.text)].filter(Boolean).join('\n');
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
  const text=visibleResumeText(resume).toLowerCase();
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
