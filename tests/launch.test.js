import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {mkdtemp,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {createServer} from 'node:http';

test('端口冲突时避开旧服务，重复启动时提示已有地址', {timeout:15000}, async t=>{
  const cwd=await mkdtemp(join(tmpdir(),'workshop-port-'));
  const old=createServer((req,res)=>res.writeHead(404).end());
  old.listen(0,'127.0.0.1');
  await once(old,'listening');
  const port=old.address().port;
  const children=[];
  t.after(async()=>{
    old.close();
    for(const child of children)if(child.exitCode===null&&child.signalCode===null){
      child.kill();
      await once(child,'exit');
    }
    await rm(cwd,{recursive:true,force:true,maxRetries:3});
  });
  function run(){
    const child=spawn(process.execPath,[resolve('server.mjs')],{cwd,windowsHide:true,
      env:{...process.env,PORT:String(port),WORKSHOP_DB:join(cwd,'test.sqlite')}});
    children.push(child);
    return child;
  }
  await writeFile(join(cwd,'.workshop-port'),String(port));
  const busy=run();
  let msg='';
  busy.stderr.on('data',data=>msg+=data);
  await once(busy,'close');
  assert.match(msg,/端口已被占用/);
  assert.doesNotMatch(msg,/Unhandled/);
  old.close();
  await once(old,'close');
  const first=run();
  await once(first.stdout,'data');
  const second=run();
  let output='';
  second.stdout.on('data',data=>output+=data);
  assert.equal((await once(second,'close'))[0],0);
  assert.ok(output.includes('已在运行')&&output.includes('127.0.0.1:'+port));
});
