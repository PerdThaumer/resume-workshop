import test from 'node:test';
import assert from 'node:assert/strict';
import {home,resumeList,importRows} from '../src/views.js';
import {button} from '../src/ui.js';

const emptyData=wizard=>({drafts:[],library:[],custom:[],wizard});
const filter={query:'',archived:false,sort:'recent'};

function workbenchPrimaryActions(html) {
  return html.match(/<div class="page-heading workbench-heading">[\s\S]*?<div class="actions wrap">([\s\S]*?)<\/div><\/div>/)?.[1]||'';
}
function resumePrimaryActions(html) {
  return html.match(/<div class="section-head page-heading">[\s\S]*?<div class="actions wrap">([\s\S]*?)<\/div><\/div>/)?.[1]||'';
}

for (const wizard of [null,{step:1}]) {
  test(`从经历生成入口 action 正确：wizard=${Boolean(wizard)}`,()=>{
    const data=emptyData(wizard);
    const homeActions=workbenchPrimaryActions(home(data));
    const resumeActions=resumePrimaryActions(resumeList(data,filter));
    assert.match(homeActions,/data-action="start"/);
    assert.match(resumeActions,/data-action="start"/);
    assert.equal(homeActions.includes('data-action="从经历生成"'),false);
    assert.equal(homeActions.includes('data-action="继续填写经历"'),false);
    assert.equal(resumeActions.includes('data-action="从经历生成"'),false);
    assert.equal(resumeActions.includes('data-action="继续填写"'),false);
    if (wizard) {
      assert.match(homeActions,/>继续填写经历<\/span>/);
      assert.match(resumeActions,/>继续填写<\/span>/);
    } else {
      assert.match(homeActions,/>从经历生成<\/span>/);
      assert.match(resumeActions,/>从经历生成<\/span>/);
    }
  });
}

test('导入任务列表可展示并筛选超过六条的历史记录',()=>{
  const jobs=Array.from({length:8},(_,index)=>({
    id:'job-'+index,status:index===7?'failed':'review',stage:'',progress:index===7?1:100,
    fileCount:1,totalChars:20,target:'岗位 '+(index+1),error:index===7?'解析失败':'',
    createdAt:new Date(2026,0,index+1).toISOString()
  }));
  const html=importRows(jobs,{limit:null,allowDelete:true});
  for(let index=1;index<=8;index+=1)assert.ok(html.includes('岗位 '+index));
  assert.equal((html.match(/data-action="import-open"/g)||[]).length,8);
  assert.equal((html.match(/data-action="import-delete"/g)||[]).length,8);
  assert.equal((html.match(/data-action="import-retry-id"/g)||[]).length,1);
  assert.ok(importRows(jobs,{limit:null,query:'岗位 8'}).includes('岗位 8'));
  assert.equal(importRows(jobs,{limit:null,query:'岗位 8'}).includes('岗位 7'),false);
  assert.ok(importRows(jobs,{limit:null,status:'failed'}).includes('岗位 8'));
  assert.equal(importRows(jobs,{limit:null,status:'review'}).includes('岗位 8'),false);
  const workbench=home(emptyData(null),jobs);
  assert.equal((workbench.match(/data-action="import-open"/g)||[]).length,6);
});

test('button 契约拒绝旧的四参数或非对象选项调用',()=>{
  assert.throws(()=>button('从经历生成','继续填写经历','start',{kind:'outline'}),/三个参数/);
  assert.throws(()=>button('文字','action','not-options'),/三个参数/);
  assert.throws(()=>button('文字','action',null),/三个参数/);
  assert.match(button('文字','action'),/data-action="action"/);
});
