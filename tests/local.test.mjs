import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {randomBytes} from 'node:crypto';
import {existsSync} from 'node:fs';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import mammoth from 'mammoth';
import {createResumeServer} from '../server/app.mjs';
import {createImportJob} from '../server/store.mjs';
import {createOcrSession} from '../server/ocr.mjs';
import {extractFileText} from '../server/importer.mjs';
import {buildResumeDocx} from '../server/docx.mjs';
import {draft} from '../src/model.js';

async function listen(server) {
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  return `http://127.0.0.1:${server.address().port}`;
}
async function close(server) {
  await new Promise(resolve=>server.close(resolve));
}
async function until(fn,timeout=8000) {
  const end=Date.now()+timeout;
  while(Date.now()<end){
    const value=await fn();
    if(value)return value;
    await new Promise(resolve=>setTimeout(resolve,80));
  }
  throw Error('等待超时');
}
function rawGet(base,path,headers={}) {
  const url=new URL(base);
  return new Promise((resolve,reject)=>{
    const request=http.request({hostname:url.hostname,port:url.port,path,method:'GET',headers},response=>{
      let body='';
      response.on('data',chunk=>body+=chunk);
      response.on('end',()=>resolve({status:response.statusCode,body,headers:response.headers}));
    });
    request.on('error',reject);
    request.end();
  });
}
async function post(base,path,body,cookie='') {
  const headers={'Content-Type':'application/json'};
  if(cookie)headers.Cookie=cookie;
  const response=await fetch(base+path,{method:'POST',headers,body:JSON.stringify(body)});
  const data=await response.json().catch(()=>({}));
  return {response,data};
}
function cookieFrom(response) {
  return (response.headers.getSetCookie?.()[0]||response.headers.get('set-cookie')||'').split(';')[0];
}
function mockProvider() {
  let requests=0;
  const server=http.createServer(async (req,res)=>{
    if (req.url!=='/v1/chat/completions') {res.writeHead(404).end();return;}
    for await (const _ of req) {}
    requests+=1;
    const body={
      choices:[{message:{content:JSON.stringify({
        profile:{name:'测试用户',contact:'test@example.com',target:'产品实习',links:'',school:'示例大学',major:'设计',grade:'2026'},
        summary:'关注用户体验。',
        items:[{kind:'personal',title:'校园二手交易原型',organization:'课程项目',role:'产品设计',start:'2025.09',end:'2026.01',
          text:'负责访谈与页面设计，完成交互原型。',evidence:'我负责访谈和页面设计',file:'项目/说明.txt'}]
      })}}],
      usage:{prompt_tokens:10,completion_tokens:20,total_tokens:30}
    };
    res.writeHead(200,{'Content-Type':'application/json'}).end(JSON.stringify(body));
  });
  return {server,requests:()=>requests};
}

test('本地单用户：工作区保存、冲突检测与 API Key 后端加密',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'resume-local-test-'));
  const {server,store}=createResumeServer({dataDir:dir,multiUser:false});
  const base=await listen(server);
  try {
    const session=await (await fetch(base+'/api/auth/session')).json();
    assert.equal(session.multi,false);
    assert.equal(session.authenticated,true);
    const workspace=await (await fetch(base+'/api/workspace')).json();
    assert.equal(workspace.data.drafts.length,0);
    workspace.data.drafts.push({id:'one',name:'测试简历'});
    const saved=await (await fetch(base+'/api/workspace',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({data:workspace.data,revision:workspace.revision})})).json();
    assert.notEqual(saved.revision,workspace.revision);
    const stored=store.db.prepare('SELECT data FROM workspaces WHERE user_id=?').get('local-user').data;
    assert.equal(stored.startsWith('enc:v1:'),true);
    assert.equal(stored.includes('测试简历'),false);
    const stale=await fetch(base+'/api/workspace',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({data:workspace.data,revision:workspace.revision})});
    assert.equal(stale.status,409);

    const model=await (await fetch(base+'/api/settings/model')).json();
    assert.equal(model.ready,false);
    const put=await fetch(base+'/api/settings/model',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({provider:'deepseek',baseUrl:'https://api.deepseek.com',model:'deepseek-chat',apiKey:'sk-secret-test-1234'})});
    assert.equal(put.status,200);
    const configured=await put.json();
    assert.equal(configured.ready,true);
    assert.equal(configured.keyLast4,'1234');
    assert.equal(configured.secret,undefined);
    assert.ok(!JSON.stringify(configured).includes('sk-secret-test-1234'));
    const sameTarget=await fetch(base+'/api/settings/model',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({provider:'deepseek',baseUrl:'https://api.deepseek.com',model:'deepseek-chat',apiKey:''})});
    assert.equal(sameTarget.status,200);
    assert.equal((await sameTarget.json()).hasKey,true);
    const changedTarget=await fetch(base+'/api/settings/model',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({provider:'custom',baseUrl:'https://other.example.com/v1',model:'other-model',apiKey:''})});
    assert.equal(changedTarget.status,400);
    assert.equal((await changedTarget.json()).error.includes('重新填写'),true);
    const after=await (await fetch(base+'/api/settings/model')).json();
    assert.equal(after.baseUrl,'https://api.deepseek.com');
    assert.equal(after.hasKey,true);
  } finally {
    await close(server);
    await rm(dir,{recursive:true,force:true});
  }
});

test('RESUME_MASTER_KEY 可替代数据目录内密钥，且加密工作区只能由同一密钥解密',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'resume-master-key-'));
  const key=randomBytes(32).toString('base64');
  const first=createResumeServer({dataDir:dir,multiUser:false,masterKey:key});
  const firstBase=await listen(first.server);
  try {
    const workspace=await (await fetch(firstBase+'/api/workspace')).json();
    workspace.data.drafts.push({id:'secret-draft',name:'保密简历'});
    const saved=await fetch(firstBase+'/api/workspace',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({data:workspace.data,revision:workspace.revision})});
    assert.equal(saved.status,200);
    assert.equal(existsSync(join(dir,'master.key')),false);
  } finally {await close(first.server);}
  const second=createResumeServer({dataDir:dir,multiUser:false,masterKey:key});
  const secondBase=await listen(second.server);
  try {
    const workspace=await (await fetch(secondBase+'/api/workspace')).json();
    assert.equal(workspace.data.drafts[0].name,'保密简历');
  } finally {await close(second.server);}
  const third=createResumeServer({dataDir:dir,multiUser:false,masterKey:randomBytes(32).toString('base64')});
  const thirdBase=await listen(third.server);
  try {
    const response=await fetch(thirdBase+'/api/workspace');
    assert.equal(response.status,500);
    assert.match((await response.json()).error,/工作区数据无法解密/);
  } finally {await close(third.server);}
  await rm(dir,{recursive:true,force:true});
});

test('文件夹导入：先本地解析，配置用户 API 后再汇总并保留来源',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'resume-import-test-'));
  const provider=mockProvider();
  const providerBase=await listen(provider.server);
  const {server}=createResumeServer({dataDir:dir,multiUser:false});
  const base=await listen(server);
  try {
    const files=[{name:'说明.txt',path:'项目/说明.txt',type:'text/plain',data:Buffer.from('校园二手交易原型。我负责访谈和页面设计，完成了交互原型。').toString('base64')}];
    const created=await post(base,'/api/imports',{files,target:'产品实习'});
    assert.equal(created.response.status,202);
    const id=created.data.job.id;
    const parsed=await until(async()=>{
      const {job}=await (await fetch(base+'/api/imports/'+id)).json();
      return job.status==='parsed'?job:null;
    });
    assert.equal(parsed.result.needsApi,true);
    assert.equal(parsed.files[0].status,'parsed');
    assert.equal(provider.requests(),0);

    const savedModel=await (await fetch(base+'/api/settings/model',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({provider:'custom',baseUrl:providerBase+'/v1',model:'mock-model',apiKey:'sk-test-key'})})).json();
    assert.equal(savedModel.ready,true);
    const test=await post(base,'/api/settings/model/test',{});
    assert.equal(test.response.status,200);
    assert.match(test.data.message,/连接成功/);

    const summarize=await post(base,'/api/imports/'+id+'/summarize',{});
    assert.equal(summarize.response.status,202);
    const review=await until(async()=>{
      const {job}=await (await fetch(base+'/api/imports/'+id)).json();
      return job.status==='review'?job:null;
    });
    assert.equal(review.result.candidate.profile.name,'测试用户');
    assert.equal(review.result.candidate.profile.target,'产品实习');
    assert.equal(review.result.candidate.items[0].title,'校园二手交易原型');
    assert.equal(review.result.candidate.items[0].evidence,'我负责访谈和页面设计');
    assert.equal(review.result.candidate.items[0].file,'项目/说明.txt');
    assert.equal(review.result.needsApi,false);
    assert.ok(provider.requests()>=2);
  } finally {
    await close(server);
    await close(provider.server);
    await rm(dir,{recursive:true,force:true});
  }
});

test('OCR：图片和扫描版 PDF 在本机识别中文',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'resume-ocr-test-'));
  const session=await createOcrSession({dataDir:dir});
  try {
    const image=await readFile(join(process.cwd(),'tests/fixtures/ocr-sample.png'));
    const imageText=await extractFileText({name:'scan.png',path:'scan.png',kind:'image'},image,buffer=>session.recognize(buffer));
    assert.match(imageText,/林知夏/);
    assert.match(imageText,/页面设计/);
    const pdf=await readFile(join(process.cwd(),'tests/fixtures/ocr-sample.pdf'));
    const pdfText=await extractFileText({name:'scan.pdf',path:'scan.pdf',kind:'pdf'},pdf,buffer=>session.recognize(buffer));
    assert.match(pdfText,/林知夏/);
    assert.match(pdfText,/交互原型/);
  } finally {
    await session.close();
    await rm(dir,{recursive:true,force:true});
  }
});

test('OCR 图片可以作为文件夹导入任务在本机解析',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'resume-ocr-job-'));
  const {server}=createResumeServer({dataDir:dir,multiUser:false});
  const base=await listen(server);
  try {
    const image=await readFile(join(process.cwd(),'tests/fixtures/ocr-sample.png'));
    const created=await post(base,'/api/imports',{
      files:[{name:'扫描图片.png',path:'扫描图片.png',type:'image/png',data:image.toString('base64')}],
      target:'产品实习'
    });
    assert.equal(created.response.status,202);
    const id=created.data.job.id;
    const parsed=await until(async()=>{
      const {job}=await (await fetch(base+'/api/imports/'+id)).json();
      return job.status==='parsed'?job:null;
    },20000);
    assert.equal(parsed.files[0].status,'parsed');
    assert.ok(parsed.totalChars>10);
    assert.match(parsed.result.files[0].preview,/林知夏/);
  } finally {
    await close(server);
    await rm(dir,{recursive:true,force:true});
  }
});

test('Word 导出包含多段实习、技能、奖项、自定义模块和来源内容',async()=>{
  const resume=draft('词稿',{name:'林知夏',contact:'lin@example.com',target:'产品实习',school:'示例大学',major:'数字媒体',grade:'2026'},[
    {id:'e1',title:'校园二手交易原型',text:'负责用户访谈和页面设计。',organization:'课程项目',role:'产品设计',start:'2025.09',end:'2026.01',confirmed:false}
  ]);
  resume.internships=[
    {id:'i1',organization:'公司 A',role:'产品实习',start:'2025.01',end:'2025.03',text:'整理竞品和需求。'},
    {id:'i2',organization:'公司 B',role:'设计助理',start:'2025.04',end:'2025.06',text:'制作交互原型。'}
  ];
  resume.skills=['Figma','SQL'];
  resume.awards=['英语六级'];
  resume.customSections=[{id:'c1',title:'科研成果',text:'参与校园服务研究。'}];
  resume.summary='关注校园公共服务。';
  const buffer=await buildResumeDocx(resume);
  assert.equal(buffer.subarray(0,2).toString(),'PK');
  const text=(await mammoth.extractRawText({buffer})).value;
  assert.match(text,/校园二手交易原型/);
  assert.match(text,/公司 A/);
  assert.match(text,/公司 B/);
  assert.match(text,/Figma/);
  assert.match(text,/英语六级/);
  assert.match(text,/科研成果/);
  assert.match(text,/关注校园公共服务/);
});

test('服务器内置服务：用户未配置自有 API 时可回退使用且不暴露 Key',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'resume-platform-test-'));
  const provider=mockProvider();
  const providerBase=await listen(provider.server);
  const platformModel={
    provider:'platform',name:'管理员提供的服务',
    baseUrl:providerBase+'/v1',model:'mock-model',secret:'sk-platform-secret',source:'platform'
  };
  const {server}=createResumeServer({dataDir:dir,multiUser:false,platformModel});
  const base=await listen(server);
  try {
    const settings=await (await fetch(base+'/api/settings/model')).json();
    assert.equal(settings.ready,true);
    assert.equal(settings.usingPlatform,true);
    assert.equal(settings.platformName,'管理员提供的服务');
    assert.equal(JSON.stringify(settings).includes('sk-platform-secret'),false);
    const tested=await post(base,'/api/settings/model/test',{});
    assert.equal(tested.response.status,200);
    const callsAfterTest=provider.requests();
    const created=await post(base,'/api/imports',{files:[{name:'说明.txt',path:'说明.txt',type:'text/plain',data:Buffer.from('校园二手交易原型，我负责访谈和页面设计。').toString('base64')}]});
    assert.equal(created.response.status,202);
    const parsed=await until(async()=>{
      const {job}=await (await fetch(base+'/api/imports/'+created.data.job.id)).json();
      return job.status==='parsed'?job:null;
    },20000);
    assert.equal(parsed.result.awaitingConsent,true);
    assert.equal(parsed.consent,false);
    assert.equal(provider.requests(),callsAfterTest);
    const retry=await post(base,'/api/imports/'+created.data.job.id+'/retry',{});
    assert.equal(retry.response.status,202);
    const parsedAgain=await until(async()=>{
      const {job}=await (await fetch(base+'/api/imports/'+created.data.job.id)).json();
      return job.status==='parsed'?job:null;
    },20000);
    assert.equal(parsedAgain.consent,false);
    assert.equal(provider.requests(),callsAfterTest);
    const summarize=await post(base,'/api/imports/'+created.data.job.id+'/summarize',{});
    assert.equal(summarize.response.status,202);
    const review=await until(async()=>{
      const {job}=await (await fetch(base+'/api/imports/'+created.data.job.id)).json();
      return job.status==='review'?job:null;
    },20000);
    assert.equal(review.result.candidate.items[0].title,'校园二手交易原型');
    assert.equal(review.consent,true);
    assert.equal(provider.requests(),callsAfterTest+1);
    const duplicate=await post(base,'/api/imports/'+created.data.job.id+'/summarize',{});
    assert.equal(duplicate.response.status,409);
    assert.equal(provider.requests(),callsAfterTest+1);
  } finally {
    await close(server);
    await close(provider.server);
    await rm(dir,{recursive:true,force:true});
  }
});

test('导入历史 API 可返回超过八条任务并按上限截断',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'resume-import-history-'));
  const {server,store}=createResumeServer({dataDir:dir,multiUser:false});
  const base=await listen(server);
  try {
    for(let index=0;index<9;index+=1)createImportJob(store,'local-user',{fileCount:0,target:'历史任务 '+(index+1)});
    const all=await (await fetch(base+'/api/imports?limit=500')).json();
    assert.equal(all.jobs.length,9);
    const limited=await (await fetch(base+'/api/imports?limit=3')).json();
    assert.equal(limited.jobs.length,3);
  } finally {
    await close(server);
    await rm(dir,{recursive:true,force:true});
  }
});

test('局域网模式：强制多用户、仅允许私有地址 Host、限速登录和 Secure Cookie',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'resume-lan-test-'));
  assert.throws(()=>createResumeServer({dataDir:dir,multiUser:false,host:'0.0.0.0'}),/多用户/);
  const {server}=createResumeServer({dataDir:dir,multiUser:true,host:'0.0.0.0',trustProxy:true});
  const base=await listen(server);
  const port=server.address().port;
  try {
    const privateHost=await rawGet(base,'/api/auth/session',{Host:`192.168.1.20:${port}`});
    assert.equal(privateHost.status,200);
    const publicHost=await rawGet(base,'/api/auth/session',{Host:`evil.example:${port}`});
    assert.equal(publicHost.status,403);

    const registered=await fetch(base+'/api/auth/register',{
      method:'POST',headers:{'Content-Type':'application/json','X-Forwarded-Proto':'https','X-Forwarded-Host':`localhost:${port}`},
      body:JSON.stringify({username:'lan-user',name:'局域网用户',password:'password-lan'})
    });
    assert.equal(registered.status,201);
    assert.match(registered.headers.get('set-cookie')||'',/Secure/);

    for(let index=0;index<8;index+=1){
      const failed=await fetch(base+'/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:'lan-user',password:'wrong-password'})});
      assert.equal(failed.status,401);
    }
    const limited=await fetch(base+'/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:'lan-user',password:'wrong-password'})});
    assert.equal(limited.status,429);
    assert.ok(Number(limited.headers.get('retry-after'))>0);
  } finally {
    await close(server);
    await rm(dir,{recursive:true,force:true});
  }
});

test('本地多用户：账号隔离、会话与资源归属',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'resume-users-test-'));
  const {server}=createResumeServer({dataDir:dir,multiUser:true});
  const base=await listen(server);
  try {
    const responseA=await fetch(base+'/api/auth/register',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:'alice',name:'Alice',password:'password-a'})});
    assert.equal(responseA.status,201);
    const cookieA=cookieFrom(responseA);
    const responseB=await fetch(base+'/api/auth/register',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:'bob',name:'Bob',password:'password-b'})});
    assert.equal(responseB.status,201);
    const cookieB=cookieFrom(responseB);
    const workspaceA=await (await fetch(base+'/api/workspace',{headers:{Cookie:cookieA}})).json();
    workspaceA.data.drafts.push({id:'alice-only',name:'Alice 的简历'});
    await fetch(base+'/api/workspace',{method:'PUT',headers:{'Content-Type':'application/json',Cookie:cookieA},body:JSON.stringify({data:workspaceA.data,revision:workspaceA.revision})});
    const workspaceB=await (await fetch(base+'/api/workspace',{headers:{Cookie:cookieB}})).json();
    assert.equal(workspaceB.data.drafts.some(draft=>draft.id==='alice-only'),false);
    const anonymous=await fetch(base+'/api/workspace');
    assert.equal(anonymous.status,401);
    const login=await fetch(base+'/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:'alice',password:'password-a'})});
    assert.equal(login.status,200);
  } finally {
    await close(server);
    await rm(dir,{recursive:true,force:true});
  }
});
