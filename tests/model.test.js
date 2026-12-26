import {test} from 'node:test';
import assert from 'node:assert/strict';
import {changedSections,draft, experience, questions, organize, snapshot, duplicate, restore, importTemplate, readStorage, normalizeDraft, analyzeJobDescription} from '../src/model.js';
import {esc} from '../src/ui.js';

test('整理仅使用已给事实，未知项可以留空',()=>{
  const original={...experience(),raw:'小组做了一个二手原型',role:'负责访谈',outcome:'形成访谈记录'};
  assert.match(organize(original),/小组做了一个二手原型。个人分工：负责访谈。实际产出：形成访谈记录。/);
  assert.deepEqual(questions(original).map(([key])=>key),['tools']);
  assert.equal(organize({...experience(),raw:'我负责页面。'}),'我负责页面。');
  assert.equal(organize(experience()),'');
});

test('副本、快照和恢复保留彼此独立的数据',()=>{
  const original=draft('产品实习');
  original.profile.school='学校 A';
  const version=snapshot(original,'初版');
  original.history.push(version);
  original.profile.school='学校 B';
  const copied=duplicate(original,'运营实习');
  copied.profile.school='学校 C';
  const restored=restore(original,version);
  assert.equal(original.profile.school,'学校 B');
  assert.equal(restored.profile.school,'学校 A');
  assert.equal(restored.history[0].content.profile.school,'学校 B');
  assert.deepEqual(copied.history,[]);
  assert.notEqual(copied.id,original.id);
});

test('模板只保留受支持字段并拒绝危险或无效值',()=>{
  const schema={schema:1,name:'学校格式',layout:'columns',color:'#123abc',size:15,leading:1.6};
  assert.equal(importTemplate({...schema,script:'<script>'}).script,undefined);
  for (const invalid of [{color:'url(https://example.com)'},{size:-1},{leading:Infinity},{layout:'unknown'},{schema:2}]) {
    assert.throws(()=>importTemplate({...schema,...invalid}));
  }
  assert.equal(esc('<img src=x> "'), '&lt;img src=x&gt; &quot;');
});

test('读取损坏存档会报告错误并返回可用工作区',()=>{
  const broken=readStorage({getItem:()=>'{failed'});
  assert.ok(broken.error);
  assert.deepEqual(broken.data.drafts,[]);
  assert.equal(readStorage({getItem:()=>null}).error,undefined);
});

test('旧数据会把单段实习迁移为多段结构，并补齐模块',()=>{
  const legacy=draft('旧稿');
  legacy.internship='在旧公司做页面设计。';
  delete legacy.internships;
  delete legacy.skills;
  delete legacy.awards;
  delete legacy.customSections;
  legacy.order=['education','entries','internship','summary'];
  normalizeDraft(legacy);
  assert.equal(legacy.internship,undefined);
  assert.equal(legacy.internships.length,1);
  assert.equal(legacy.internships[0].text,'在旧公司做页面设计。');
  assert.deepEqual(legacy.skills,[]);
  assert.deepEqual(legacy.awards,[]);
  assert.deepEqual(legacy.customSections,[]);
  assert.ok(legacy.order.includes('skills'));
  assert.ok(legacy.order.includes('awards'));
  assert.ok(legacy.order.includes('custom'));
  assert.equal(legacy.order.at(-1),'summary');
});

test('JD 匹配：本地提取关键词、给出覆盖分并区分已匹配与缺口',()=>{
  const resume=draft('产品稿',{name:'林知夏',target:'产品实习'},[
    {id:'e1',title:'校园二手交易原型',text:'负责用户访谈和原型设计，使用 Figma 完成页面。'}
  ]);
  resume.skills=['SQL','数据分析'];
  const result=analyzeJobDescription(
    '岗位职责：负责用户研究、原型设计和数据分析。任职要求：熟悉 Figma、SQL，具备良好的沟通能力和团队协作能力。',
    resume
  );
  assert.ok(result.score>=0&&result.score<=100);
  assert.ok(result.matched.includes('Figma'));
  assert.ok(result.matched.includes('用户研究'));
  assert.ok(result.matched.includes('SQL'));
  assert.ok(result.missing.includes('沟通能力'));
  assert.ok(result.missing.includes('团队协作'));
  assert.equal(result.matched.length+result.missing.length,result.keywords.length);
  assert.throws(()=>analyzeJobDescription('',resume),/岗位描述/);
});

test('版本比较忽略保存时间，精准定位内容与版式差异',()=>{
  const r=draft('产品实习');
  const version=snapshot(r);
  r.updated='2026-01-01';
  assert.deepEqual(changedSections(r,version.content),[]);
  r.profile.name='示例姓名';
  r.style.leading=1.8;
  assert.deepEqual(changedSections(r,version.content),['基本资料','模板与版式']);
  r.archived=true;
  assert.equal(restore(r,version).archived,true);
  assert.equal(duplicate(r,'新副本').archived,false);
});
