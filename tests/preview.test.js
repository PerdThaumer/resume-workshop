import test from 'node:test';
import assert from 'node:assert/strict';
import {hasPreviewContent} from '../src/preview.js';
import {draft} from '../src/model.js';

test('空稿不输出正文，只有技能或隐藏模块时不冒充有内容',()=>{
  const empty=draft('空稿');
  assert.equal(hasPreviewContent(empty),false);
  assert.equal(hasPreviewContent(null),false);

  const skillOnly=draft('只有技能');
  skillOnly.skills=['SQL'];
  assert.equal(hasPreviewContent(skillOnly),true);

  const hidden=draft('全部隐藏');
  hidden.skills=['SQL'];
  hidden.hidden=[...hidden.order];
  assert.equal(hasPreviewContent(hidden),false);
});

test('基本信息或图形也算有效预览内容',()=>{
  const named=draft('有姓名');
  named.profile.name='林知夏';
  assert.equal(hasPreviewContent(named),true);

  const shaped=draft('有图形');
  shaped.shapes=[{id:'shape-1',type:'text',page:1,x:10,y:10,w:100,h:40,text:'签名'}];
  assert.equal(hasPreviewContent(shaped),true);
});
