import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import * as m from '../src/model.js';
import {analyzeJobDescription,jobCopy,evidenceFor} from '../src/match.js';
import {parseFile} from '../server/importer.mjs';
import {buildResumeDocx} from '../server/docx.mjs';
import {textChanges} from "../src/views.js";
import {trashChanges,planRestore,backupBlob,checkMerge,backupLimit} from '../src/restore.js';
import {extractResume} from '../server/providers.mjs';
test('Word 文字回读、岗位覆盖、隐藏栏目、备份合并',async()=>{
  const d=m.draft('测试',{name:'小李',school:'示例学校',gpa:'3.8'});
  d.rows.projects.push({...m.row('projects'),title:'Python'});
  d.rows.contacts.push({...m.row('contacts'),title:'微信',text:'test-abc'});
  d.rows.education.push({...m.row('education'),title:'第二学校'});
  d.rows.skills.push({...m.row('skills'),title:'SQL'});
  d.hidden=['skills'];
  const a=analyzeJobDescription('Python SQL',d);
  assert.ok(a.matched.includes('Python')&&a.missing.includes('SQL'));
  const {text}=await parseFile({name:'a.docx',data:(await buildResumeDocx(d)).toString('base64')});
  for(const v of ['小李','第二学校','test-abc','Python','3.8'])assert.ok(text.includes(v),v);
  assert.ok(!text.includes('SQL'));
  const state={...m.initial(),drafts:[d]};
  const plan=planRestore(JSON.stringify(state),m.initial());
  assert.equal(plan.changes.drafts.length,1);
  assert.equal(planRestore(JSON.stringify(state),state).added,0);
});
test('解析文本与大小限制',async()=>{
  assert.equal((await parseFile({name:'a.txt',data:Buffer.from('校园项目').toString('base64')})).text,'校园项目');
  await assert.rejects(parseFile({name:'a.txt',data:Buffer.alloc(8388609).toString('base64')}));
});
test('用户确认后的模型汇总，模拟服务',async t=>{
  t.mock.method(globalThis,'fetch',async(url,opts)=>{
    assert.ok(opts.body.includes('用户访谈'));
    return Response.json({choices:[{message:{content:JSON.stringify({profile:{name:'林同学'},items:[{kind:'course',title:'课程',text:'用户访谈'}]})}}]});
  });
  const {candidate}=await extractResume({baseUrl:'http://127.0.0.1:11434/v1',model:'test'},[{status:'parsed',name:'材料',extracted_text:'用户访谈'}]);
  assert.equal(candidate.items[0].text,'用户访谈');
});
for(const ext of ['png','pdf'])test('本机 OCR '+ext,async()=>{
  const data=await readFile('tests/fixtures/ocr-sample.'+ext);
  const r=await parseFile({name:'sample.'+ext,data:data.toString('base64')});
  assert.match(r.text,/林知夏/);assert.match(r.text,ext==='pdf'?/交互原型/:/页面设计/);
});

test('岗位副本只改变副本的目标和相关条目顺序，不填入缺失技能',()=>{
  const d=m.draft('原件');
  d.rows.projects.push({...m.row('projects'),title:'调研'},{...m.row('projects'),title:'Python'});
  const original=structuredClone(d);
  const result=jobCopy(d,'Python SQL','数据实习');
  assert.deepEqual(d,original);
  assert.equal(result.rows.projects[0].title,'Python');
  assert.equal(result.profile.target,'数据实习');
  assert.ok(result.match.missing.includes('SQL'));
  assert.notEqual(result.id,d.id);
  assert.deepEqual(jobCopy(d,'Python SQL','实习',false).rows,d.rows);
  assert.throws(()=>jobCopy(d,'','实习'));
});
test('投递检查区分必须修复与可选建议',()=>{
  const d=m.draft();
  assert.deepEqual(m.deliveryChecks(d,{warnings:[]}).filter(i=>i.required).map(i=>i.key),['name','contact']);
  d.profile.name='李';d.profile.phone='123';
  assert.equal(m.deliveryChecks(d,{warnings:['图形 1 可能遮挡正文。']}).filter(i=>i.required).length,0);
  assert.ok(m.deliveryChecks(d,{warnings:['某段文字无法排入纸面。']}).some(i=>i.required&&i.key==='layout'));
});

test('求职方向和图形文字不能冒充能力证据',()=>{
  const d=m.draft();
  d.shapes.push({type:'text',text:'SQL'});
  const c=jobCopy(d,'Python SQL','Python SQL');
  assert.equal(c.match.assessable,false);
  assert.equal(c.match.score,0);
  c.rows.projects.push({...m.row('projects'),text:'用 Python 清洗数据'});
  const a=analyzeJobDescription('Python SQL',c);
  assert.ok(a.assessable&&a.score>0&&a.score<100);
  assert.ok(a.missing.includes('SQL'));
  assert.equal(evidenceFor(c,['Python'])[0].hits[0].key,'projects');
  c.hidden.push('projects');
  assert.equal(analyzeJobDescription('Python SQL',c).assessable,false);
});
test('撤销正文不会复活已清除的岗位记录或旧名称',()=>{
  const r=m.draft('原稿');
  r.match={text:'SQL'};
  const before=m.editState(r);
  r.name='新名';r.profile.city='北京';delete r.match;
  Object.assign(r,before);
  assert.equal(r.name,'新名');assert.equal(r.match,undefined);
  assert.equal(r.profile.city,'');
});
test('回收站跳过冲突或独立恢复，其他稿件始终可恢复',()=>{
  const a=m.draft('A'),b=m.draft('B');
  const data={...m.initial(),drafts:[a],trash:[a,b].map(item=>({id:m.uid(),kind:'drafts',item}))};
  const skipped=trashChanges(data,data.trash,new Map());
  assert.equal(skipped.drafts.length,2);assert.equal(skipped.trash.length,1);
  const copies=trashChanges(data,data.trash,new Map([[data.trash[0].id,'copy']]));
  assert.equal(new Set(copies.drafts.map(x=>x.id)).size,3);
  assert.equal(copies.trash.length,0);
  assert.equal(a.name,'A');
});

test('岗位匹配分开相近工具，识别否定、学习与冲突，保留真实别名',()=>{
  const d=m.draft();
  for(const [jd,text,score] of [
    ['TypeScript','仅掌握 JavaScript',0],['Git','日常使用 GitHub',0],['TypeScript','熟练使用 TS',100],
    ['Python SQL','从未使用过 Python 和 SQL',0],['Python','正在学习 Python',0],
    ['HTML 和 CSS','HTML',50],['Python','用 Python 分析数据，但另一个项目从未用 Python',0],
    ['Python SQL','不会 SQL，但熟练使用 Python',50],['Excel','会使用 Excel',100]
  ]){
    d.summary=text;
    assert.equal(analyzeJobDescription(jd,d).score,score,text);
  }
});
test('隐藏未核对经历只提醒，显示后阻止导出',()=>{
  const d=m.draft();
  d.profile.name='甲';d.profile.phone='123';d.entries=[{title:'校园',text:'正文',confirmed:false}];
  d.hidden=['entries'];
  assert.ok(!m.deliveryChecks(d).some(x=>x.required));
  assert.equal(m.pendingEntries(d).length,0);
  d.hidden=[];
  assert.ok(m.deliveryChecks(d).some(x=>x.required&&x.key==='entries'));
});
test('备份冲突另存副本并重连导入资料，恢复后保持独立身份',async()=>{
  const d=m.draft('原件'),e=m.experience();
  e.raw='采访和研究了学校周边的交通情况';
  d.entries=[m.resumeEntry(e)];d.history.push(m.snapshot(d));
  const local={...m.initial(),drafts:[d],library:[e],imports:[{text:'不应导出'}],trash:[{id:'删除记录'}]};
  const text=await backupBlob(local).text();
  assert.ok(!text.includes('不应导出')&&!text.includes('删除记录'));
  d.summary='新版';e.raw='新版资料';
  const plan=planRestore(text,local);
  assert.equal(plan.conflicts.length,2);
  const merged=plan.resolve(['copy','copy']);
  const copy=merged.drafts[1];copy.profile.target='新目标';
  const restored=m.restore(copy,copy.history[0]);
  assert.equal(restored.parentId,d.id);
  assert.equal(restored.id,copy.id);
  assert.equal(restored.profile.target,'新目标');
  assert.equal(restored.name,copy.name);
  assert.equal(restored.entries[0].source,merged.library[1].id);
  assert.equal(d.entries[0].source,e.id);
  assert.equal(m.restore(copy,copy.history[0],{name:true,job:true}).name,d.name);
  assert.ok(checkMerge(local,merged)<backupLimit);
  assert.throws(()=>checkMerge(local,{huge:'x'.repeat(16*1024*1024)}),/容量/);
  assert.equal(m.similarMaterials({...e,id:'new',raw:'采访和研究了学校周边的交通情况。'},merged.library).length,1);
});

test('分栏目插入、解除关联、同步与跨格式导出规则',async()=>{
  const d=m.draft('复用');d.profile.name='甲';d.profile.phone='123';
  for(const [type,key] of Object.entries({internship:'internship',personal:'projects',club:'entries',award:'awards',research:'custom'})){
    const item={...m.experience(type),raw:'不应导出'+type,role:'助理',date:'2025'};
    const e=m.insertMaterial(d,item);
    assert.equal(m.materialItems(d,item.id)[0].key,key);
    assert.ok(m.deliveryChecks(d).some(i=>i.required&&i.key===key));
    assert.equal(m.makeMaterial(item,key,{independent:true}).source,undefined);
    assert.equal(m.makeMaterial(item,key,{previous:e}).id,e.id);
    d.hidden.push(key);
  }
  assert.equal(m.pendingEntries(d).length,0);
  assert.equal(m.deliveryChecks(d).filter(i=>i.required).length,0);
  const {text}=await parseFile({name:'test.docx',data:(await buildResumeDocx(m.exportDraft(d))).toString('base64')});
  assert.ok(!text.includes('不应导出'));
  const changes=planRestore(await backupBlob({...m.initial(),drafts:[d]}).text(),m.initial()).resolve([]);
  assert.equal(m.materialItems(changes.drafts[0]).length,5);
  assert.equal(m.naming(m.draft('复用'),[d]).name,'复用（2）');
});
test('同文异 ID 不显示删除新增，来源和图片替换有明细，歧义需手动选择',()=>{
  const a=m.draft(),b=m.draft();
  for(const r of [a,b])r.rows.projects.push({...m.row('projects'),title:'校报',text:'制作校报版面与插画'});
  assert.deepEqual(m.changedSections(a,b),[]);
  assert.equal(textChanges(a,b),'');
  a.rows.projects[0].source='old';b.rows.projects[0].source='new';
  a.shapes=[{id:'i',type:'image',src:'a'}];b.shapes=[{...a.shapes[0],src:'b'}];
  assert.match(textChanges(a,b).replace(/<[^>]+>/g,''),/新关联资料/);
  assert.match(textChanges(a,b),/替换图片/);
  b.rows.projects.push({...b.rows.projects[0],id:'another'});
  const diff=m.differences(a,b);
  assert.equal(diff.candidates[0].possible.length,2);
  assert.equal(m.differences(a,b,{[diff.candidates[0].key]:'another'}).candidates.length,0);
});
test('同批恢复重连工作稿、历史、分步核对、移除记录及收藏',async()=>{
  const e={...m.experience('internship'),raw:'旧版'},d=m.draft();
  m.insertMaterial(d,e);d.history.push(m.snapshot(d));
  const local={...m.initial(),drafts:[d],library:[{...e,raw:'新版'}],custom:[{...m.templates[0],id:'mytemplate',name:'本地'}]};
  local.trash=[{kind:'drafts',item:d,id:'a'},{kind:'library',item:e,id:'b'}];
  const result=trashChanges(local,local.trash,new Map([['a','copy'],['b','copy']]));
  for(const r of [result.drafts[0],result.drafts[0].history[0].content])assert.equal(r.rows.internship[0].source,result.library[0].id);
  assert.equal(d.rows.internship[0].source,e.id);
  const backup={...m.initial(),custom:[{...local.custom[0],name:'备份'}],favorites:['mytemplate'],library:[e],
    wizard:{profile:m.emptyProfile(),entries:[e],removed:[{entry:e,index:0}],step:3,review:{[e.id]:{text:'旧版',choice:'accept'}}}};
  const plan=planRestore(await backupBlob(backup).text(),local);
  const merged=plan.resolve(plan.conflicts.map(()=>'copy'));
  assert.deepEqual(merged.favorites,[merged.custom[1].id]);
  const id=merged.library[1].id;
  assert.equal(merged.wizard.entries[0].id,id);
  assert.equal(merged.wizard.removed[0].entry.id,id);
  assert.equal(merged.wizard.review[id].text,'旧版');
  assert.ok(merged.wizard.prompts[id]);
});
test('岗位条件区分语序、并列否定、任选、部分满足和人工核对',()=>{
  const r=m.draft();
  for(const [jd,text,score,fulfillment] of [
    ['Python','Python 没有学过',0,0],['Python','Python 还在学习',0,0],
    ['SQL','我不会 Python, SQL 和 Java',0,0],['Python','没有导师指导也能独立用 Python 完成分析',100,100],
    ['SQL','熟练使用 MySQL',0,50],['Python 或 Java','使用 Python',50,100]
  ]){
    r.summary=text;
    const a=analyzeJobDescription(jd,r);
    assert.deepEqual([a.score,a.fulfillment],[score,fulfillment],text);
  }
  const a=analyzeJobDescription('必须 Python，SQL 优先，本科及以上，3年工作经验',r);
  assert.equal(a.requirements.filter(x=>x.manual).length,2);
  assert.equal(a.fulfillment,100);
});
