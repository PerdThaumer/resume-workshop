import test from 'node:test';
import assert from 'node:assert/strict';
import {uid,draft,experience,snapshot,duplicate,copy} from '../src/model.js';

test('randomUUID 缺失时 uid 使用 getRandomValues 生成 UUID v4',()=>{
  const crypto=globalThis.crypto;
  const randomUUID=crypto.randomUUID;
  try {
    crypto.randomUUID=undefined;
    const value=uid();
    assert.match(value,/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    const other=uid();
    assert.notEqual(value,other);
  } finally {
    crypto.randomUUID=randomUUID;
  }
});

test('randomUUID 缺失时新建、资料、快照和复制仍可创建独立记录',()=>{
  const crypto=globalThis.crypto;
  const randomUUID=crypto.randomUUID;
  try {
    crypto.randomUUID=undefined;
    const first=draft('无 UUID 兼容');
    const second=draft('另一份');
    assert.notEqual(first.id,second.id);
    const item=experience('course');
    assert.ok(item.id);
    const version=snapshot({...first,id:'existing-id'});
    assert.ok(version.id);
    assert.equal(snapshot({...first,id:'existing-id'}).id===version.id,false);
    const copy=duplicate(first,'副本');
    assert.notEqual(copy.id,first.id);
    assert.equal(copy.name,'副本');
  } finally {
    crypto.randomUUID=randomUUID;
  }
});

test('structuredClone 缺失时深拷贝退化为 JSON 数据副本',()=>{
  const original=globalThis.structuredClone;
  try {
    globalThis.structuredClone=undefined;
    const value={profile:{name:'林知夏'},entries:[{title:'项目'}]};
    const cloned=copy(value);
    assert.deepEqual(cloned,value);
    cloned.profile.name='不同的人';
    assert.equal(value.profile.name,'林知夏');
    const record=draft('兼容复制',{...value.profile});
    assert.equal(record.profile.name,'林知夏');
  } finally {
    globalThis.structuredClone=original;
  }
});

test('Web Crypto 不可用时给出可展示的用户错误',()=>{
  const crypto=globalThis.crypto;
  const randomUUID=crypto.randomUUID;
  const getRandomValues=crypto.getRandomValues;
  try {
    crypto.randomUUID=undefined;
    crypto.getRandomValues=undefined;
    assert.throws(()=>uid(),error=>{
      assert.equal(error.message,'ID_GENERATOR_UNAVAILABLE');
      assert.match(error.userMessage,/浏览器无法创建记录/);
      return true;
    });
  } finally {
    crypto.randomUUID=randomUUID;
    crypto.getRandomValues=getRandomValues;
  }
});
