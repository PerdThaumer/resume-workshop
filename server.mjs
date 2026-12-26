import http from 'node:http';
import {createHash} from 'node:crypto';
import {createApi} from './api.mjs';
import {readFile, writeFile, mkdtemp, rm, access} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {spawn} from 'node:child_process';
import {setTimeout as wait} from 'node:timers/promises';

const lan=process.argv.includes('--lan');
const remember=!process.env.PORT&&!lan;
const saved=remember?await readFile('.workshop-port','utf8').catch(e=>{
  if(e.code!=='ENOENT')throw e;
  return '';
}):'';
let port=Number(process.env.PORT||saved.trim()||4173);
if(!Number.isInteger(port)||port<1||port>65535){
  console.error('端口无效，请检查 PORT 或 .workshop-port。');
  process.exit(1);
}
const host=lan?'0.0.0.0':'127.0.0.1';
const hosts=new Set();
const instance=createHash('sha256').update(JSON.stringify([import.meta.url,lan,process.env.WORKSHOP_DB])).digest('hex');
const assets = new Map([
  ['/src/interview.js',['src/interview.js','text/javascript']],
  ['/src/services.js',['src/services.js','text/javascript']],
  ['/',['index.html','text/html']], ...['tools.js','workbench.js','match.js','restore.js','app.js','model.js','preview.js','ui.js','views.js'].map(file => ['/src/'+file,['src/'+file,'text/javascript']]),
  ...['tools','style','workspace','assistant','print'].map(name=>['/src/'+name+'.css',['src/'+name+'.css','text/css']]),
  ['/src/workshop.svg',['src/workshop.svg','image/svg+xml']],
  ['/src/experience.webp',['src/experience.webp','image/webp']]
]);
const browsers = [
  process.env.RESUME_BROWSER,
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  '/usr/bin/chromium','/usr/bin/google-chrome','/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
].filter(Boolean);
let printing = false;

async function renderPDF(browser,temp,input) {
  const profile=join(temp,'profile');
  const process=spawn(browser,['--headless','--disable-gpu','--no-first-run','--disable-background-networking',
    '--remote-debugging-port=0',`--user-data-dir=${profile}`,'about:blank'],{windowsHide:true,stdio:'ignore'});
  let failure, socket, timer;
  process.on('error',error=>failure=error);
  try {
    let port;
    for(let i=0;i<100 && !port;i+=1){
      if(failure)throw failure;
      try {port=(await readFile(join(profile,'DevToolsActivePort'),'utf8')).split(/\s/)[0];}
      catch {await wait(100);}
    }
    if(!port)throw Error('浏览器启动超时');
    const targets=await (await fetch(`http://127.0.0.1:${port}/json/list`,{signal:AbortSignal.timeout(4000)})).json();
    socket=new WebSocket(targets.find(target=>target.type==='page').webSocketDebuggerUrl);
    let next=0;
    const pending=new Map();
    const events=new Map();
    socket.addEventListener('message',event=>{
      const message=JSON.parse(event.data);
      if(message.method)events.get(message.method)?.();
      if(!pending.has(message.id))return;
      const {resolve,reject}=pending.get(message.id);
      pending.delete(message.id);
      if(message.error)reject(Error(message.error.message));else resolve(message.result);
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
      if(navigation.errorText)throw Error(navigation.errorText);
      await loaded;
      await send('Runtime.evaluate',{expression:'document.fonts.ready.then(() => true)',awaitPromise:true,returnByValue:true});
      const result=await send('Page.printToPDF',{preferCSSPageSize:true,printBackground:true,displayHeaderFooter:false});
      return Buffer.from(result.data,'base64');
    };
    return await Promise.race([render(),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('PDF 排版超时')),18000);})]);
  } finally {
    clearTimeout(timer);
    if(socket?.readyState===WebSocket.OPEN)socket.close();
    process.kill();
  }
}

async function pdf(req,res) {
  if (req.headers.origin !== req.site || req.headers['content-type'] !== 'application/json') {
    res.writeHead(403).end();
    return;
  }
  if (printing) {res.writeHead(429).end(); return;}
  let size = 0;
  let temp;
  printing = true;
  try {
    const chunks = [];
    for await (const chunk of req) {
      size += chunk.length;
      if (size > 16_000_000) {res.writeHead(413).end(); return;}
      chunks.push(chunk);
    }
    const {pages} = JSON.parse(Buffer.concat(chunks).toString());
    if (typeof pages !== 'string' || !pages.startsWith('<div class="print-pages">') ||
        /<(?!\/?(?:div|article|header|h[1-4]|p|span|strong|img|aside|main)\b)[^>]*>/i.test(pages)) {
      res.writeHead(400).end();
      return;
    }
    let browser;
    for (const candidate of browsers) {
      try {await access(candidate); browser = candidate; break;} catch {}
    }
    if (!browser) {res.writeHead(503).end(); return;}
    temp = await mkdtemp(join(tmpdir(),'resume-workshop-'));
    const input = join(temp,'resume.html');
    const printStyles = (await Promise.all(['style','print'].map(name=>readFile(new URL('./src/'+name+'.css',import.meta.url),'utf8')))).join('\n');
    await writeFile(input,`<!doctype html><html lang="zh-CN"><meta charset="utf-8">
      <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'">
      <style>${printStyles}</style><body class="export-file">${pages}</body></html>`);
    const data = await renderPDF(browser,temp,input);
    if (data.subarray(0,5).toString() !== '%PDF-') throw Error('Invalid PDF');
    res.writeHead(200,{'Content-Type':'application/pdf','Content-Disposition':'attachment; filename="resume.pdf"'}).end(data);
  } catch (error) {
    console.error('PDF 导出失败', error.code || error.message);
    if (!res.headersSent) res.writeHead(500).end();
  } finally {
    // Each render owns its temp directory. Cleanup must not block the next print.
    printing = false;
    if (temp) await rm(temp,{recursive:true,force:true,maxRetries:4,retryDelay:300}).catch(()=>{});
  }
}

let api;
const server=http.createServer(async (req,res) => {
  res.setHeader('X-Content-Type-Options','nosniff');
  res.setHeader('Cache-Control','no-store');
  res.setHeader('Referrer-Policy','no-referrer');
  res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; frame-src blob:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'");
  if (!hosts.has(req.headers.host)) {res.writeHead(403).end(); return;}
  if(req.url==='/instance'&&req.method==='HEAD'&&req.socket.remoteAddress==='127.0.0.1'){
    res.writeHead(200,{'X-Workshop-Instance':instance}).end();return;
  }
  req.site='http://'+req.headers.host;
  if(lan&&req.url==='/pdf'){
    req.url='/api/pdf';
    return api(req,res,()=>pdf(req,res));
  }
  if(req.url.startsWith('/api/'))return api(req,res);
  if (req.method === 'POST' && req.url === '/pdf') {await pdf(req,res); return;}
  const asset = assets.get(req.url);
  if (!asset || req.method !== 'GET') {res.writeHead(404).end(); return;}
  try {
    res.setHeader('Content-Type',asset[1].startsWith('text/')?asset[1]+'; charset=utf-8':asset[1]);
    const body=await readFile(fileURLToPath(new URL(asset[0],import.meta.url)));
    const etag='"'+createHash('sha256').update(body).digest('base64url')+'"';
    res.setHeader('Cache-Control','no-cache');
    res.setHeader('ETag',etag);
    if(req.headers['if-none-match']===etag){res.writeHead(304).end();return;}
    res.end(body);
  } catch {res.end();}
});

const {networkInterfaces}=await import('node:os');
function start(){
  const address='http://127.0.0.1:'+port;
  function showAddresses(){
    console.log('本机访问：'+address);
    if(lan)console.log('仅限可信局域网，HTTP 未加密',Array.from(hosts,h=>'http://'+h));
    if(process.platform==='win32'&&process.argv.includes('--open')&&process.env.WORKSHOP_NO_OPEN!=='1'){
      const opener=spawn('explorer.exe',[address+'/'],{windowsHide:true,stdio:'ignore'});
      opener.on('error',()=>console.warn('请在浏览器中打开上方地址。'));
      opener.unref();
    }
  }
  hosts.clear();
  hosts.add('127.0.0.1:'+port);
  if(lan)for(const net of Object.values(networkInterfaces()).flat()){
    if(net.family==='IPv4'&&/^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(net.address))hosts.add(net.address+':'+port);
  }
  async function failed(error){
    server.off('listening',ready);
    if(error.code!=='EADDRINUSE'){
      console.error('无法启动简历工坊：',error.message);
      process.exitCode=1;return;
    }
    const other=await fetch(address+'/instance',{method:'HEAD',redirect:'error',signal:AbortSignal.timeout(1200)}).catch(()=>null);
    if(other?.headers.get('X-Workshop-Instance')===instance){
      console.log('简历工坊已在运行，可关闭这个重复启动的窗口。');
      showAddresses();return;
    }
    if(remember&&!saved&&port<4183){
      console.log(port+' 端口已被占用，尝试 '+(port+1));
      port++;start();return;
    }
    console.error(port+' 端口已被占用。为避免切换数据，请关闭冲突的服务后重试，或明确设置 PORT 使用其他端口。');
    process.exitCode=1;
  }
  function ready(){
    server.off('error',failed);
    api=createApi('http://'+host+':'+port,port,{lan});
    if(remember&&!saved)writeFile('.workshop-port',String(port),{flag:'wx'}).catch(()=>console.warn('未能记住端口，请保存以下访问地址。'));
    console.log('简历工坊已启动，请保持此窗口开启。');
    showAddresses();
  }
  server.once('error',failed).once('listening',ready).listen(port,host);
}
start();
