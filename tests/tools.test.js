import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import * as m from '../src/model.js';
import {analyzeJobDescription} from '../src/match.js';
import {parseFile} from '../server/importer.mjs';
import {buildResumeDocx} from '../server/docx.mjs';
import {planRestore} from '../src/restore.js';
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
