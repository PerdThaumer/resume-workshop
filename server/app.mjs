import http from 'node:http';
import https from 'node:https';
import {readFile,writeFile,mkdtemp,rm,access} from 'node:fs/promises';
import {tmpdir,networkInterfaces,hostname as osHostname} from 'node:os';
import {join} from 'node:path';
import {isIP} from 'node:net';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {spawn} from 'node:child_process';
import {setTimeout as wait} from 'node:timers/promises';
import {
  createStore,closeStore,hasUsers,createUser,authenticateUser,getUser,getLocalUser,
  createSession,getSessionUser,deleteSession,getWorkspace,saveWorkspace,
  getModelSettings,getEffectiveModelSettings,saveModelSettings,clearModelKey,createImportJob,getImportJob,listImportJobs,
  markStaleImports,authorizeImportJob
} from './store.mjs';
import {validateUploadFiles,startImport,resumeImport,removeImportJob} from './importer.mjs';
import {testModelSettings,normalizeBaseUrl,isLoopbackUrl,modelAvailable,ProviderError} from './providers.mjs';
import {buildResumeDocx} from './docx.mjs';

const ROOT=fileURLToPath(new URL('../',import.meta.url));
const COOKIE='rw_session';
const MAX_JSON=64_000_000;
const assets=new Map([
  ['/',['index.html','text/html']],
  ...['app.js','boot.js','model.js','preview.js','ui.js','views.js'].map(file=>['/src/'+file,['src/'+file,'text/javascript']]),
  ['/src/style.css',['src/style.css','text/css']],
  ['/src/experience.webp',['src/experience.webp','image/webp']]
]);
const browsers=[
  process.env.RESUME_BROWSER,
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  '/usr/bin/chromium','/usr/bin/google-chrome','/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
].filter(Boolean);
let printing=false;

function cookieValue(req,name) {
  for (const part of String(req.headers.cookie||'').split(';')) {
    const index=part.indexOf('=');
    if (index<0) continue;
    if (part.slice(0,index).trim()===name) return decodeURIComponent(part.slice(index+1).trim());
  }
  return '';
}

function setSessionCookie(res,token,{secure=false,maxAge=30*86400}={}) {
  res.setHeader('Set-Cookie',`${COOKIE}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure?'; Secure':''}`);
}

function clearSessionCookie(res,{secure=false}={}) {
  res.setHeader('Set-Cookie',`${COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure?'; Secure':''}`);
}

function json(res,status,body) {
  res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});
  res.end(JSON.stringify(body));
}

function text(res,status,message) {
  res.writeHead(status,{'Content-Type':'text/plain; charset=utf-8'});
  res.end(message);
}

function readBody(req,limit=MAX_JSON) {
  return new Promise((resolve,reject)=>{
    let size=0;
    const chunks=[];
    req.on('data',chunk=>{
      size+=chunk.length;
      if (size>limit) {reject(Object.assign(Error('请求内容过大。'),{status:413}));req.destroy();return;}
      chunks.push(chunk);
    });
    req.on('end',()=>resolve(Buffer.concat(chunks)));
    req.on('error',reject);
  });
}

async function readJson(req,limit=MAX_JSON) {
  const buffer=await readBody(req,limit);
  if (!buffer.length) return {};
  try {return JSON.parse(buffer.toString('utf8'));}
  catch {throw Object.assign(Error('请求内容不是有效的 JSON。'),{status:400});}
}

function safeMessage(error) {
  return String(error?.message||'请求失败。').slice(0,400);
}

function requireUser(store,req,res) {
  if (!store.multiUser) return getLocalUser();
  const token=cookieValue(req,COOKIE);
  const user=getSessionUser(store,token);
  if (!user) {json(res,401,{error:'请先登录。'});return null;}
  return user;
}

function firstHeader(value) {
  return String(Array.isArray(value)?value[0]:value||'').split(',')[0].trim();
}
function normalizeHostname(value) {
  return String(value||'').trim().toLowerCase().replace(/^\[|\]$/g,'').replace(/\.$/,'');
}
function isLoopbackHostname(name) {
  return ['localhost','127.0.0.1','::1'].includes(normalizeHostname(name));
}
function isPrivateHostname(name) {
  const value=normalizeHostname(name);
  if (isIP(value)===4) {
    const parts=value.split('.').map(Number);
    return parts[0]===10 || (parts[0]===172&&parts[1]>=16&&parts[1]<=31) || (parts[0]===192&&parts[1]===168) ||
      (parts[0]===169&&parts[1]===254) || (parts[0]===100&&parts[1]>=64&&parts[1]<=127);
  }
  if (isIP(value)===6) {
    return /^(fc|fd|fe8|fe9|fea|feb)/i.test(value);
  }
  return false;
}
function parseHostHeader(value) {
  const text=firstHeader(value);
  if (!text) return null;
  try {
    const url=new URL(`http://${text}`);
    return {hostname:normalizeHostname(url.hostname),port:url.port,raw:text.toLowerCase()};
  } catch {return null;}
}
function hostnameAllowed(name,config) {
  const hostname=normalizeHostname(name);
  if (!hostname) return false;
  if (isLoopbackHostname(hostname)) return true;
  if (config.allowedHosts.has(hostname)) return true;
  if (config.lan && (config.localAddresses.has(hostname)||isPrivateHostname(hostname))) return true;
  if (config.lan) {
    const machine=normalizeHostname(osHostname());
    if (hostname===machine||hostname===`${machine}.local`) return true;
  }
  return false;
}
function isSecureRequest(req,config) {
  if (req.socket?.encrypted) return true;
  return Boolean(config.trustProxy&&firstHeader(req.headers['x-forwarded-proto'])==='https');
}
function hostAllowed(req,config) {
  const header=config.trustProxy?firstHeader(req.headers['x-forwarded-host'])||req.headers.host:req.headers.host;
  const parsed=parseHostHeader(header);
  if (!parsed) return false;
  if (!config.trustProxy&&parsed.port!==String(config.port)) return false;
  return hostnameAllowed(parsed.hostname,config);
}
function isSameOrigin(req,config) {
  const origin=req.headers.origin;
  if (!origin) return true;
  const header=config.trustProxy?firstHeader(req.headers['x-forwarded-host'])||req.headers.host:req.headers.host;
  return origin===`http://${header}`||origin===`https://${header}`;
}

function stateForAuth(store,user) {
  return {id:user.id,username:user.username,name:user.name,created_at:user.created_at};
}

function publicModelSettings(store,userId) {
  const own=getModelSettings(store,userId,{secret:true});
  const effective=getEffectiveModelSettings(store,userId);
  const ready=modelAvailable(effective);
  delete own.secret;
  return {
    ...own,ready,
    usingPlatform:effective.source==='platform',
    platformAvailable:Boolean(store.platformModel&&modelAvailable(store.platformModel)),
    platformName:store.platformModel?.name||'',
    platformModel:store.platformModel?.model||''
  };
}

export function createResumeServer({dataDir,multiUser=false,host='127.0.0.1',allowedHosts=[],trustProxy=false,tls=null,masterKey=null,platformModel=null}={}) {
  const lan=!isLoopbackHostname(host);
  if (lan&&!multiUser) throw Error('局域网访问必须同时开启本地多用户模式（RESUME_MULTI_USER=1）。');
  const store=createStore({dataDir,multiUser,masterKey});
  store.platformModel=platformModel;
  markStaleImports(store);
  let server;
  const allowed=Array.isArray(allowedHosts)?allowedHosts:String(allowedHosts||'').split(',');
  const hostConfig={
    host:normalizeHostname(host),lan,trustProxy,
    allowedHosts:new Set(allowed.map(value=>{
      const text=String(value||'').trim();
      if(!text)return '';
      return parseHostHeader(text)?.hostname||normalizeHostname(text);
    }).filter(Boolean)),
    localAddresses:new Set(Object.values(networkInterfaces()).flat().filter(Boolean).map(entry=>normalizeHostname(entry.address))),
    port:''
  };
  const authFailures=new Map();
  const AUTH_WINDOW=10*60*1000;
  const USER_LIMIT=8;
  const IP_LIMIT=25;
  const clientIp=req=>hostConfig.trustProxy
    ?firstHeader(req.headers['x-forwarded-for'])||req.socket?.remoteAddress||'unknown'
    :req.socket?.remoteAddress||'unknown';
  const failureKeys=(req,username)=>[
    {key:`ip:${clientIp(req)}`,limit:IP_LIMIT},
    {key:`user:${clientIp(req)}|${username}`,limit:USER_LIMIT}
  ];
  const authBlocked=(req,username)=>{
    const now=Date.now();
    for(const {key,limit} of failureKeys(req,username)){
      const entry=authFailures.get(key);
      if(!entry)continue;
      if(entry.until<=now){authFailures.delete(key);continue;}
      if(entry.count>=limit)return Math.ceil((entry.until-now)/1000);
    }
    return 0;
  };
  const recordAuthFailure=(req,username)=>{
    const now=Date.now();
    for(const {key} of failureKeys(req,username)){
      const entry=authFailures.get(key);
      const next=entry&&entry.until>now?{count:entry.count+1,until:now+AUTH_WINDOW}:{count:1,until:now+AUTH_WINDOW};
      authFailures.set(key,next);
    }
    if(authFailures.size>2000){
      for(const [key,entry] of authFailures)if(entry.until<=now)authFailures.delete(key);
    }
  };
  const clearUserAuthFailure=(req,username)=>{
    authFailures.delete(`user:${clientIp(req)}|${username}`);
  };

  async function pdf(req,res) {
    if (!isSameOrigin(req,hostConfig) || req.headers['content-type'] !== 'application/json') {
      res.writeHead(403).end();
      return;
    }
    if (printing) {res.writeHead(429).end();return;}
    let size=0;
    let temp;
    printing=true;
    try {
      const chunks=[];
      for await (const chunk of req) {
        size+=chunk.length;
        if (size>16_000_000) {res.writeHead(413).end();return;}
        chunks.push(chunk);
      }
      const {pages}=JSON.parse(Buffer.concat(chunks).toString());
      if (typeof pages!=='string' || !pages.startsWith('<div class="print-pages">') ||
          /<(?!\/?(?:div|article|header|h[1-4]|p|span|strong|img|aside|main)\b)[^>]*>/i.test(pages)) {
        res.writeHead(400).end();
        return;
      }
      let browser;
      for (const candidate of browsers) {
        try {await access(candidate);browser=candidate;break;} catch {}
      }
      if (!browser) {res.writeHead(503).end();return;}
      temp=await mkdtemp(join(tmpdir(),'resume-workshop-'));
      const input=join(temp,'resume.html');
      const printStyles=await readFile(join(ROOT,'src/style.css'),'utf8');
      await writeFile(input,`<!doctype html><html lang="zh-CN"><meta charset="utf-8">
        <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'">
        <style>${printStyles}</style><body class="export-file">${pages}</body></html>`);
      const data=await renderPDF(browser,temp,input);
      if (data.subarray(0,5).toString()!=='%PDF-') throw Error('Invalid PDF');
      res.writeHead(200,{'Content-Type':'application/pdf','Content-Disposition':'attachment; filename="resume.pdf"'}).end(data);
    } catch (error) {
      console.error('PDF 导出失败',error.code||error.message);
      if (!res.headersSent) res.writeHead(500).end();
    } finally {
      if (temp) await rm(temp,{recursive:true,force:true,maxRetries:4,retryDelay:300}).catch(()=>{});
      printing=false;
    }
  }

  async function renderPDF(browser,temp,input) {
    const profile=join(temp,'profile');
    const child=spawn(browser,['--headless','--disable-gpu','--no-first-run','--disable-background-networking',
      '--remote-debugging-port=0',`--user-data-dir=${profile}`,'about:blank'],{windowsHide:true,stdio:'ignore'});
    let failure,socket,timer;
    child.on('error',error=>failure=error);
    try {
      let port;
      for (let i=0;i<100&&!port;i+=1) {
        if (failure) throw failure;
        try {port=(await readFile(join(profile,'DevToolsActivePort'),'utf8')).split(/\s/)[0];}
        catch {await wait(100);}
      }
      if (!port) throw Error('浏览器启动超时');
      const targets=await (await fetch(`http://127.0.0.1:${port}/json/list`,{signal:AbortSignal.timeout(4000)})).json();
      socket=new WebSocket(targets.find(target=>target.type==='page').webSocketDebuggerUrl);
      let next=0;
      const pending=new Map();
      const events=new Map();
      socket.addEventListener('message',event=>{
        const message=JSON.parse(event.data);
        if (message.method) events.get(message.method)?.();
        if (!pending.has(message.id)) return;
        const {resolve,reject}=pending.get(message.id);
        pending.delete(message.id);
        if (message.error) reject(Error(message.error.message));else resolve(message.result);
      });
      const send=(method,params={})=>new Promise((resolve,reject)=>{
        pending.set(++next,{resolve,reject});
        socket.send(JSON.stringify({id:next,method,params}));
      });
      const render=async()=>{
        await new Promise((resolve,reject)=>{
          socket.addEventListener('open',resolve,{once:true});
          socket.addEventListener('error',reject,{once:true});
        });
        await send('Page.enable');
        const loaded=new Promise(resolve=>events.set('Page.loadEventFired',resolve));
        const navigation=await send('Page.navigate',{url:pathToFileURL(input).href});
        if (navigation.errorText) throw Error(navigation.errorText);
        await loaded;
        await send('Runtime.evaluate',{expression:'document.fonts.ready.then(() => true)',awaitPromise:true,returnByValue:true});
        const result=await send('Page.printToPDF',{preferCSSPageSize:true,printBackground:true,displayHeaderFooter:false});
        return Buffer.from(result.data,'base64');
      };
      return await Promise.race([render(),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('PDF 排版超时')),18000);})]);
    } finally {
      clearTimeout(timer);
      if (socket?.readyState===WebSocket.OPEN) socket.close();
      child.kill();
    }
  }

  async function api(req,res,url) {
    const path=url.pathname;
    const method=req.method;
    if (method!=='GET' && !isSameOrigin(req,hostConfig)) {json(res,403,{error:'请求来源无效。'});return;}

    if (path==='/api/auth/session' && method==='GET') {
      if (!store.multiUser) {
        json(res,200,{multi:false,authenticated:true,hasUsers:true,user:getLocalUser()});
        return;
      }
      const user=getSessionUser(store,cookieValue(req,COOKIE));
      json(res,200,{multi:true,authenticated:Boolean(user),hasUsers:hasUsers(store),user:user?stateForAuth(store,user):null});
      return;
    }

    if (path==='/api/auth/register' && method==='POST') {
      if (!store.multiUser) {json(res,403,{error:'当前是单机版，不需要注册账号。'});return;}
      const body=await readJson(req);
      const username=String(body.username||'').trim().toLowerCase();
      const password=String(body.password||'');
      const name=String(body.name||username).trim().slice(0,60)||username;
      if (!/^[a-z0-9][a-z0-9_.-]{2,39}$/.test(username)) {json(res,400,{error:'用户名需为 3-40 位小写字母、数字、下划线、点或短横线。'});return;}
      if (password.length<8) {json(res,400,{error:'密码至少需要 8 位。'});return;}
      let user;
      try {user=createUser(store,{username,name,password});}
      catch {json(res,409,{error:'这个用户名已经被使用。'});return;}
      const session=createSession(store,user.id);
      setSessionCookie(res,session.token,{secure:isSecureRequest(req,hostConfig)});
      json(res,201,{user:stateForAuth(store,user),multi:true});
      return;
    }

    if (path==='/api/auth/login' && method==='POST') {
      if (!store.multiUser) {json(res,403,{error:'当前是单机版，不需要登录。'});return;}
      const body=await readJson(req);
      const username=String(body.username||'').trim().toLowerCase();
      const retry=authBlocked(req,username);
      if (retry) {
        res.setHeader('Retry-After',String(retry));
        json(res,429,{error:`登录失败次数过多，请在 ${Math.ceil(retry/60)} 分钟后重试。`});
        return;
      }
      const user=authenticateUser(store,username,String(body.password||''));
      if (!user) {
        recordAuthFailure(req,username);
        json(res,401,{error:'用户名或密码不正确。'});return;
      }
      clearUserAuthFailure(req,username);
      const session=createSession(store,user.id);
      setSessionCookie(res,session.token,{secure:isSecureRequest(req,hostConfig)});
      json(res,200,{user:stateForAuth(store,user),multi:true});
      return;
    }

    if (path==='/api/auth/logout' && method==='POST') {
      if (store.multiUser) deleteSession(store,cookieValue(req,COOKIE));
      clearSessionCookie(res,{secure:isSecureRequest(req,hostConfig)});
      json(res,200,{ok:true});
      return;
    }

    const user=requireUser(store,req,res);
    if (!user) return;

    if (path==='/api/export/docx' && method==='POST') {
      try {
        const body=await readJson(req);
        if (!body.draft || typeof body.draft!=='object') {json(res,400,{error:'简历数据无效。'});return;}
        const buffer=await buildResumeDocx(body.draft);
        const name=String(body.draft.name||'简历').trim().replace(/[<>:"/\\|?*\x00-\x1f]/g,'_').slice(0,80)||'简历';
        const filename=encodeURIComponent(name+'.docx');
        res.writeHead(200,{
          'Content-Type':'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
          'Content-Disposition':`attachment; filename="resume.docx"; filename*=UTF-8''${filename}`,
          'Content-Length':buffer.length
        });
        res.end(buffer);
      } catch (error) {
        json(res,error.status||400,{error:safeMessage(error)});
      }
      return;
    }

    if (path==='/api/workspace' && method==='GET') {
      json(res,200,getWorkspace(store,user.id));return;
    }
    if (path==='/api/workspace' && method==='PUT') {
      const body=await readJson(req);
      const result=saveWorkspace(store,user.id,body.data,body.revision);
      if (result.conflict) {json(res,409,{error:'conflict',...result});return;}
      json(res,200,result);return;
    }

    if (path==='/api/settings/model' && method==='GET') {
      json(res,200,publicModelSettings(store,user.id));return;
    }
    if (path==='/api/settings/model' && method==='PUT') {
      const body=await readJson(req);
      const provider=String(body.provider||'openai-compatible').trim().slice(0,40)||'openai-compatible';
      const model=String(body.model||'').trim().slice(0,160);
      if (!model) {json(res,400,{error:'请填写模型名称。'});return;}
      let baseUrl;
      try {baseUrl=normalizeBaseUrl(body.baseUrl);}
      catch (error) {json(res,400,{error:error.message});return;}
      const previous=getModelSettings(store,user.id,{secret:true});
      const apiKey=typeof body.apiKey==='string'?body.apiKey.trim():'';
      const sameTarget=previous.provider===provider&&previous.baseUrl===baseUrl;
      const keepsKey=Boolean(previous.secret&&sameTarget);
      if (!apiKey && !keepsKey && !isLoopbackUrl(baseUrl)) {
        const message=previous.secret&&!sameTarget?'更改服务商或 API 地址后，请重新填写 API Key。':'请填写 API Key。只有本机地址（如 Ollama）可以留空。';
        json(res,400,{error:message});return;
      }
      saveModelSettings(store,user.id,{provider,baseUrl,model,apiKey});
      json(res,200,publicModelSettings(store,user.id));return;
    }
    if ((path==='/api/settings/model/key' || path==='/api/settings/model') && method==='DELETE') {
      clearModelKey(store,user.id);
      json(res,200,publicModelSettings(store,user.id));return;
    }
    if (path==='/api/settings/model/test' && method==='POST') {
      const settings=getEffectiveModelSettings(store,user.id);
      try {
        const result=await testModelSettings(settings);
        json(res,200,result);
      } catch (error) {
        json(res,400,{error:error instanceof ProviderError?error.message:safeMessage(error)});
      }
      return;
    }

    if (path==='/api/imports' && method==='GET') {
      const requested=Number.parseInt(url.searchParams.get('limit')||'50',10);
      const limit=Number.isFinite(requested)?Math.min(Math.max(requested,1),500):50;
      json(res,200,{jobs:listImportJobs(store,user.id,limit)});return;
    }
    if (path==='/api/imports' && method==='POST') {
      const body=await readJson(req);
      let files;
      try {files=validateUploadFiles(body.files);}
      catch (error) {json(res,error.status||400,{error:error.message});return;}
      const {job}=startImport(store,user.id,{files,target:body.target});
      json(res,202,{job});return;
    }

    const importMatch=path.match(/^\/api\/imports\/([^/]+)(?:\/(summarize|retry))?$/);
    if (importMatch) {
      const id=importMatch[1];
      const action=importMatch[2]||'';
      if (!action && method==='GET') {
        const job=getImportJob(store,user.id,id);
        if (!job) {json(res,404,{error:'导入任务不存在。'});return;}
        json(res,200,{job});return;
      }
      if (!action && method==='DELETE') {
        const removed=removeImportJob(store,user.id,id);
        if (!removed) {json(res,404,{error:'导入任务不存在。'});return;}
        json(res,200,{ok:true});return;
      }
      if ((action==='summarize'||action==='retry') && method==='POST') {
        const job=getImportJob(store,user.id,id);
        if (!job) {json(res,404,{error:'导入任务不存在。'});return;}
        if (['queued','extracting','summarizing'].includes(job.status)) {
          json(res,409,{error:'任务正在处理中，请稍候。'});return;
        }
        if (action==='summarize') {
          if (job.status==='review') {json(res,409,{error:'这份导入已经完成模型汇总。'});return;}
          if (job.status!=='parsed') {json(res,400,{error:'当前任务还没有可以发送给模型的解析结果。'});return;}
          const settings=getEffectiveModelSettings(store,user.id);
          if (!modelAvailable(settings)) {json(res,400,{error:'请先配置可用的模型服务。'});return;}
          authorizeImportJob(store,user.id,id);
        }
        if (action==='retry' && job.status==='review') {json(res,409,{error:'这份导入已经完成，不需要重试。'});return;}
        const running=resumeImport(store,user.id,id);
        json(res,202,{job:getImportJob(store,user.id,id),running:Boolean(running)});return;
      }
    }

    json(res,404,{error:'接口不存在。'});
  }

  const requestHandler=async (req,res)=>{
    res.setHeader('X-Content-Type-Options','nosniff');
    res.setHeader('Cache-Control','no-store');
    res.setHeader('Referrer-Policy','no-referrer');
    res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; frame-src blob:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'");
    if (!hostAllowed(req,hostConfig)) {res.writeHead(403).end();return;}
    try {
      if (req.method==='POST' && req.url==='/pdf') {await pdf(req,res);return;}
      const url=new URL(req.url,'http://local');
      if (url.pathname.startsWith('/api/')) {await api(req,res,url);return;}
      const asset=assets.get(url.pathname);
      if (!asset || req.method!=='GET') {res.writeHead(404).end();return;}
      try {
        res.writeHead(200,{'Content-Type':asset[1].startsWith('text/')?asset[1]+'; charset=utf-8':asset[1]});
        res.end(await readFile(join(ROOT,asset[0])));
      } catch {res.end();}
    } catch (error) {
      if (!res.headersSent) json(res,error.status||500,{error:safeMessage(error)});
      else res.end();
    }
  };

  server=tls?https.createServer(tls,requestHandler):http.createServer(requestHandler);
  server.on('listening',()=>{hostConfig.port=String(server.address()?.port||'');});
  server.on('close',()=>closeStore(store));
  return {server,store};
}

function lanAddresses() {
  const result=[];
  for(const entries of Object.values(networkInterfaces())){
    for(const entry of entries||[]){
      if(!entry.internal&&entry.family==='IPv4')result.push(entry.address);
    }
  }
  return [...new Set(result)];
}

export function startServer({dataDir,multiUser=false,port=4173,host='127.0.0.1',allowedHosts=[],trustProxy=false,tls=null,masterKey=null,platformModel=null}={}) {
  const {server,store}=createResumeServer({dataDir,multiUser,host,allowedHosts,trustProxy,tls,masterKey,platformModel});
  server.listen(port,host,()=>{
    const address=server.address();
    const scheme=tls?'https':'http';
    const wildcard=['0.0.0.0','::','[::]'].includes(host);
    const urls=wildcard
      ?[`${scheme}://127.0.0.1:${address.port}`,...lanAddresses().map(ip=>`${scheme}://${ip}:${address.port}`)]
      :[`${scheme}://${host.includes(':')&&!host.startsWith('[')?`[${host}]`:host}:${address.port}`];
    console.log('简历工坊已启动：');
    for(const url of urls)console.log('  '+url);
    if (multiUser) console.log('本地多用户模式已开启。');
    if (!['127.0.0.1','localhost','::1','[::1]'].includes(host)) {
      console.log('局域网访问已开启。请只允许可信设备访问，并建议通过 HTTPS 或可信反向代理使用。');
      if(!tls&&!trustProxy)console.warn('警告：当前使用 HTTP，局域网内登录会话和 API Key 传输未加密。');
    }
    if(store.platformModel)console.log(`内置默认模型服务已配置：${store.platformModel.name}（${store.platformModel.model}）`);
  });
  return {server,store};
}
