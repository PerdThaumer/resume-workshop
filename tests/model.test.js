import {test} from 'node:test';
import assert from 'node:assert/strict';
import {row,reachable,contactLabel,changedSections,draft, experience, questions, organize, snapshot, duplicate, restore, importTemplate, readStorage} from '../src/model.js';
import {esc} from '../src/ui.js';

test('整理仅使用已给事实，未知项可以留空',()=>{
  const original={...experience(),raw:'小组做了一个二手原型',role:'负责访谈',outcome:'形成访谈记录'};
  assert.match(organize(original),/小组做了一个二手原型。个人分工：负责访谈。实际产出：形成访谈记录。/);
  assert.deepEqual(questions(original).map(([key])=>key),['tools']);
  assert.equal(organize({...experience(),raw:'我负责页面。'}),'我负责页面。');
  assert.equal(organize(experience()),'');
});

test('旧稿升级保留顺序与联系方式，新增项目和自定义栏目可恢复',()=>{
  const old=draft('旧稿',{contact:'student@example.com'});
  delete old.rows;
  delete old.titles;
  old.order=['entries','education','summary','internship'];
  const version=snapshot(old);
  const {data}=readStorage({getItem:()=>JSON.stringify({schema:1,drafts:[old],library:[],custom:[]})});
  const r=data.drafts[0];
  assert.deepEqual(r.order.slice(0,4),old.order);
  assert.equal(contactLabel(r.profile),'邮箱');
  r.profile.contact='';
  assert.equal(reachable(r),false);
  r.profile.phone='123456';
  assert.ok(reachable(r));
  r.profile.phone='';
  r.rows.contacts.push({...row('contacts'),title:'微信',text:'sample'});
  assert.ok(reachable(r));
  r.rows.projects.push({...row('projects'),title:'作品'});
  r.titles.projects='研究项目';
  const saved=snapshot(r);
  r.rows.projects[0].title='修改';
  assert.equal(restore(r,saved).rows.projects[0].title,'作品');
  assert.deepEqual(restore(r,version).rows.projects,[]);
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
