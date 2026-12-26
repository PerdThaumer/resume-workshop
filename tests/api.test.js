import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {createApi} from '../api.mjs';

test('账号隔离、版本冲突、注销全部会话和 AI 请求边界',async t=>{
  let api,forwarded;
  const server=createServer((req,res)=>api(req,res));
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(()=>server.close());
  const origin='http://127.0.0.1:'+server.address().port;
  api=createApi(origin,0,{file:':memory:',upstream:async(url,opts)=>{
    forwarded={url,...opts};
    return Response.json({choices:[{message:{content:'建议稿'}}]});
  }});
  async function call(path,body={},cookie='',status=200,from=origin){
    const res=await fetch(origin+'/api/'+path,{method:'POST',headers:{Origin:from,Cookie:cookie,'Content-Type':'application/json'},body:JSON.stringify(body)});
    assert.equal(res.status,status,path);
    return {cookie:res.headers.get('set-cookie')?.split(';')[0],...await res.json()};
  }
  const a={email:'a@example.com',password:'test-password-1'};
  const b={...a,email:'b@example.com'};
  await call('register',a,'',403,'https://example.com');
  const first=(await call('register',a)).cookie;
  await call('register',a,'',409);
  await call('login',{...a,password:'invalid-123'},'',401);
  const second=(await call('login',a)).cookie;
  const other=(await call('register',b)).cookie;
  const {id}=await call('session',{},first);
  const file={name:'经历.txt',data:Buffer.from('活动策划').toString('base64')};
  const {cookie:ignored,...sourceFile}=await call('parse',{id,file,keep:true},first);
  const otherId=(await call('session',{},other)).id;
  const batch=await call('jobs',{id,op:'start',keep:true,files:[{...file,path:'社团/经历.txt'},{...file,name:'错误.docx'}]},first);
  const job=batch.id;
  const settle=async()=>{
    for(let i=0;i<100;i++){
      const result=await call('jobs',{id,op:'read',job},second);
      if(result.state!=='running')return result;
      await new Promise(resolve=>setTimeout(resolve,25));
    }
    assert.fail('导入未完成');
  };
  const partial=await settle();
  assert.equal(partial.done,1);
  assert.equal(partial.failed,1);
  assert.equal(partial.files[0].name,'社团/经历.txt');
  assert.equal(partial.files[0].text,'活动策划');
  assert.ok(partial.files[0].source);
  assert.match(partial.errors[0],/错误.docx/);
  await call('jobs',{id:otherId,op:'read',job},other,400);
  assert.deepEqual((await call('jobs',{id:otherId,op:'list'},other)).jobs,[]);
  await call('jobs',{id,op:'retry',job},second);
  assert.equal((await settle()).files[0].source,partial.files[0].source);
  await call('jobs',{id,op:'remove',job},first);
  await call('jobs',{id,op:'read',job},first,400);
  await call('source',{id:otherId,source:sourceFile.source},other,404);
  const download=await fetch(origin+'/api/source',{method:'POST',headers:{Origin:origin,Cookie:second,'Content-Type':'application/json'},body:JSON.stringify({id,source:sourceFile.source})});
  assert.equal(await download.text(),'活动策划');
  const data={imports:[{files:[sourceFile]}],schema:1,revision:'one',drafts:[{name:'私有'}],library:[],custom:[]};
  await call('save',{id,data},first);
  const usage=await call('storage',{id},first);
  assert.equal(usage.files,1);
  assert.ok(usage.bytes>=Buffer.byteLength('活动策划'));
  await call('storage',{id},other,401);
  assert.equal((await call('storage',{id:otherId},other)).files,0);
  await call('save',{id,data},other,401);
  await call('save',{id,data:{...data,revision:'two'}},second,409);
  assert.equal((await call('session',{},other)).raw,null);
  const ai={provider:'DeepSeek',model:'deepseek-v4-flash',task:'polish',key:'fake-test-key',text:'测试内容'};
  await call('ai',{...ai,provider:'https://example.org'},first,400);
  assert.equal((await call('ai',ai,first)).text,'建议稿');
  assert.equal(forwarded.headers.Authorization,'Bearer '+ai.key);
  assert.ok(!forwarded.body.includes(ai.key));
  await call('ai',{...ai,task:'interview',text:'我不知道怎么开始'},first);
  assert.match(JSON.parse(forwarded.body).messages[0].content,/每轮只问一个/);
  assert.deepEqual(JSON.parse((await call('session',{},second)).raw),data);
  const credential={id,provider:ai.provider,model:ai.model,key:ai.key};
  await call('credential',credential,'',401);
  await call('credential',credential,other,401);
  await call('credential',{...credential,key:''},first,400);
  const meta=await call('credential',credential,first);
  assert.deepEqual(meta.saved,[{provider:ai.provider,model:ai.model}]);
  const savedRequest={...ai,key:undefined,saved:true,id};
  assert.ok(!JSON.stringify(await call('session',{},second)).includes(ai.key));
  await call('ai',savedRequest,other,401);
  await call('ai',{...savedRequest,provider:'OpenAI'},second,409);
  await call('credential',{...credential,provider:'OpenAI',key:'second-fake-key'},second);
  await call('ai',{...savedRequest,provider:'OpenAI'},first);
  assert.equal(forwarded.headers.Authorization,'Bearer second-fake-key');
  await call('logout',{id},second);
  await call('ai',savedRequest,second,401);
  const fresh=(await call('login',a)).cookie;
  await call('ai',savedRequest,fresh);
  assert.equal(forwarded.headers.Authorization,'Bearer '+ai.key);
  await call('credential',{id,provider:ai.provider,remove:true},fresh);
  await call('ai',savedRequest,first,409);
  assert.equal((await call('session',{},first)).saved.length,1);
  await call('delete',{id,password:'invalid-123'},first,401);
  await call('delete',{id,password:a.password},first);
  for(const cookie of [first,second,fresh])assert.equal((await call('session',{},cookie)).id,undefined);
  await call('login',a,'',401);
  assert.equal((await call('session',{},other)).email,b.email);
});

test('局域网要求登录，拒绝跨来源，Ollama 无密钥且模型标签可用',async t=>{
  let api;
  const server=createServer((req,res)=>{req.site='http://'+req.headers.host;return api(req,res);});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(()=>server.close());
  const origin='http://127.0.0.1:'+server.address().port;
  let sent;
  api=createApi(origin,1,{lan:true,file:':memory:',upstream:async(url,options)=>{
    sent={url,options};
    return Response.json({choices:[{message:{content:'测试稿'}}]});
  }});
  const call=(path,data,cookie='',from=origin)=>fetch(origin+'/api/'+path,{method:'POST',headers:{'Content-Type':'application/json',Origin:from,Cookie:cookie},body:JSON.stringify(data)});
  assert.equal((await (await call('session',{})).json()).lan,true);
  for(const path of ['parse','word','extract','ai','save'])assert.equal((await call(path,{})).status,401);
  assert.equal((await call('session',{},'','http://example.org')).status,403);
  const reg=await call('register',{email:'local@example.org',password:'test-account-321'});
  const cookie=reg.headers.get('set-cookie').split(';')[0];
  const result=await call('ai',{task:'polish',provider:'Ollama',model:'qwen3:8b',text:'内容'},cookie);
  assert.equal(result.status,200);
  assert.match(sent.url,/127\.0\.0\.1:11434/);
  assert.equal(sent.options.headers.Authorization,undefined);
});

test('后台模型汇总经确认启动，刷新后可取回结果，访客互相隔离',async t=>{
  const request=globalThis.fetch;
  let calls=0;
  t.mock.method(globalThis,'fetch',async(url,opts)=>{
    calls++;
    assert.ok(opts.body.includes('访谈'));
    return Response.json({choices:[{message:{content:JSON.stringify({profile:{name:'林同学'},items:[{kind:'course',title:'活动',text:'访谈'}]})}}]});
  });
  let api;
  const server=createServer((req,res)=>api(req,res));
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(()=>server.close());
  const origin='http://127.0.0.1:'+server.address().port;
  api=createApi(origin,0,{file:':memory:'});
  const auth={job:'job-a',guest:'a'.repeat(64)};
  const call=async(path,body,status=200)=>{
    const r=await request(origin+'/api/'+path,{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify({...auth,...body})});
    assert.equal(r.status,status);return r.json();
  };
  assert.equal((await call('jobs',{op:'list'})).summaries.length,0);
  assert.equal(calls,0);
  await call('extract',{provider:'Ollama',model:'test',files:[{name:'报告.txt',status:'parsed',extracted_text:'访谈'}]});
  await call('jobs',{op:'candidate',guest:'b'.repeat(64)},400);
  const result=await call('jobs',{op:'candidate'});
  assert.equal(result.candidate.items[0].text,'访谈');
  assert.equal(calls,1);
  await call('jobs',{op:'forget'});
  await call('jobs',{op:'candidate'},400);
});
