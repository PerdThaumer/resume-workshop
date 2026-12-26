import assert from 'node:assert/strict';
import http from 'node:http';
import {spawn} from 'node:child_process';
import {access,mkdir,mkdtemp,readFile,readdir,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {setTimeout as wait} from 'node:timers/promises';
import WebSocket from 'ws';
import {PDFParse} from 'pdf-parse';
import mammoth from 'mammoth';

const port=4187;
const base=`http://127.0.0.1:${port}`;
const dir=await mkdtemp(join(tmpdir(),'resume-browser-'));
const browserPath=process.env.RESUME_BROWSER||'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
await access(browserPath);

let provider,browser,server,ws;
const logs=[];
let browserErr='',serverErr='',providerRequests=0,providerDelay=0,browserExit=null,phase='准备测试';
let id=0;
const pending=new Map();

async function until(fn,timeout=15000){
  const end=Date.now()+timeout;
  while(Date.now()<end){
    try {const value=await fn();if(value)return value;} catch {}
    await wait(120);
  }
  throw Error('操作超时');
}
function send(method,params={}){
  return new Promise((resolve,reject)=>{
    const key=++id;
    const timer=setTimeout(()=>{
      pending.delete(key);
      reject(Error('浏览器响应超时 '+method));
    },20000);
    pending.set(key,{resolve,reject,timer});
    ws.send(JSON.stringify({id:key,method,params}));
  });
}
async function js(code){
  const result=await send('Runtime.evaluate',{expression:code,returnByValue:true,awaitPromise:true});
  if(result.exceptionDetails)throw Error(result.exceptionDetails.exception?.description||result.exceptionDetails.text);
  return result.result.value;
}
const q=selector=>'document.querySelector('+JSON.stringify(selector)+')';
const exists=(selector,timeout=15000)=>until(()=>js(`Boolean(${q(selector)})`),timeout);
async function clickPoint(selector){
  const point=await js(`(async()=>{
    const el=${q(selector)};
    if(!el)return {error:'元素不存在'};
    el.scrollIntoView({block:'center',inline:'center'});
    await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
    const rect=el.getBoundingClientRect();
    if(!rect.width||!rect.height)return {error:'元素不可见'};
    const x=rect.left+rect.width/2,y=rect.top+rect.height/2;
    const hit=document.elementFromPoint(x,y);
    if(!hit)return {error:'没有命中元素'};
    if(!(hit===el||el.contains(hit)))return {error:'元素被遮挡',covered:hit.outerHTML.slice(0,240)};
    return {x,y};
  })()`);
  if(point.error)throw Error(`点击 ${selector} 失败：${point.error}${point.covered?' '+point.covered:''}`);
  return point;
}
async function click(selector){
  const {x,y}=await clickPoint(selector);
  await send('Input.dispatchMouseEvent',{type:'mouseMoved',x,y});
  await send('Input.dispatchMouseEvent',{type:'mousePressed',x,y,button:'left',clickCount:1,buttons:1});
  await send('Input.dispatchMouseEvent',{type:'mouseReleased',x,y,button:'left',clickCount:1,buttons:0});
}
const action=name=>click(`[data-action="${name}"]:not([disabled])`);
const setValue=(selector,value)=>js(`(()=>{const el=${q(selector)};el.value=${JSON.stringify(value)};el.dispatchEvent(new Event('input',{bubbles:true}));})()`);
async function waitForText(selector,text){
  return until(()=>js(`(${q(selector)}?.textContent||'').includes(${JSON.stringify(text)})`));
}
function safeStack(error){
  return String(error?.stack||'').split('\n').slice(0,12).map(line=>
    line.replace(/sk-[A-Za-z0-9_-]{6,}/g,'sk-***')
      .replace(/https?:\/\/[^\s)]+/g,url=>{
        try {
          const parsed=new URL(url);
          return parsed.origin+parsed.pathname;
        } catch {return '[url]';}
      })
  ).join('\n');
}
async function templateCardsInfo(){
  return js(`[...document.querySelectorAll('.template-card')].map(card=>{
    const sheet=card.querySelector('.template-sheet');
    const page=sheet?.querySelector('.resume-page');
    return {
      id:card.dataset.id,action:card.dataset.action,mounted:Boolean(page),
      content:page?.querySelectorAll('.resume-header,.resume-block,.resume-shape').length||0,
      width:page?.getBoundingClientRect().width||0,
      scale:Number(getComputedStyle(sheet).getPropertyValue('--sheet-scale'))||0,
      text:page?.textContent||sheet?.textContent||''
    };
  })`);
}
function assertTemplateCards(cards,label){
  assert.equal(cards.length,3,`${label} 应有三个模板`);
  for(const card of cards){
    assert.equal(card.mounted,true,`${label} ${card.id} 未挂载页面`);
    assert.ok(card.content>0,`${label} ${card.id} 没有正文内容`);
    assert.ok(card.width>0,`${label} ${card.id} 页面宽度为 0`);
    assert.ok(card.scale>0,`${label} ${card.id} 缩略缩放为 0`);
  }
}
async function screenshot(name){
  const result=await send('Page.captureScreenshot',{format:'png'});
  const target=process.env.RESUME_SCREENSHOT?process.env.RESUME_SCREENSHOT.replace('.png','-'+name+'.png'):join(dir,name+'.png');
  await writeFile(target,Buffer.from(result.data,'base64'));
}

try {
  provider=http.createServer(async (req,res)=>{
    for await (const _ of req) {}
    if (req.url!=='/v1/chat/completions') {res.writeHead(404).end();return;}
    providerRequests+=1;
    if(providerDelay)await wait(providerDelay);
    res.writeHead(200,{'Content-Type':'application/json'});
    res.end(JSON.stringify({choices:[{message:{content:JSON.stringify({
      profile:{name:'林知夏',contact:'lin@example.com',target:'产品实习',links:'portfolio.example.com',school:'示例大学',major:'数字媒体',grade:'2026'},
      summary:'关注校园公共服务体验。',
      skills:['Figma','用户访谈'],
      awards:['英语六级'],
      items:[
        {kind:'personal',title:'校园二手交易原型',organization:'课程项目',role:'产品设计',start:'2025.09',end:'2026.01',
          text:'负责访谈与页面设计，完成交互原型。',evidence:'我负责访谈和页面设计',file:'项目/说明.txt'},
        {kind:'internship',title:'产品设计实习',organization:'校园服务中心',role:'产品设计助理',start:'2025.03',end:'2025.08',
          text:'整理新生常见问题，完成入学清单与手机端原型。',evidence:'整理新生在报到期间的常见问题',file:'实习/记录.txt'}
      ]
    })}}],usage:{total_tokens:30}}));
  });
  await new Promise(resolve=>provider.listen(0,'127.0.0.1',resolve));
  const providerBase=`http://127.0.0.1:${provider.address().port}/v1`;

  phase='启动本地服务';
  server=spawn(process.execPath,['server.mjs'],{env:{...process.env,PORT:String(port),RESUME_DATA_DIR:join(dir,'data'),RESUME_MULTI_USER:'0'},windowsHide:true,stdio:['ignore','ignore','pipe']});
  server.stderr?.on('data',chunk=>{serverErr=(serverErr+chunk).slice(-8000);});
  await until(async()=> (await fetch(base+'/api/auth/session')).ok);

  phase='启动浏览器';
  browser=spawn(browserPath,['--headless=new','--disable-gpu','--no-sandbox','--no-first-run','--disable-background-timer-throttling','--disable-renderer-backgrounding',
    '--remote-debugging-port=0',`--user-data-dir=${join(dir,'profile')}`,'about:blank'],{windowsHide:true,stdio:['ignore','ignore','pipe']});
  browser.stderr?.on('data',chunk=>{browserErr=(browserErr+chunk).slice(-8000);});
  browser.on('exit',(code,signal)=>{browserExit={code,signal};});
  const devtools=await until(async()=>{
    try {return await readFile(join(dir,'profile','DevToolsActivePort'),'utf8');} catch {return null;}
  });
  const debugPort=devtools.split(/\s/)[0];
  const target=(await until(async()=>{
    try {return (await (await fetch(`http://127.0.0.1:${debugPort}/json/list`)).json()).find(item=>item.type==='page');}
    catch {return null;}
  }));
  ws=new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve,reject)=>{ws.addEventListener('open',resolve,{once:true});ws.addEventListener('error',reject,{once:true});});
  ws.addEventListener('message',event=>{
    const message=JSON.parse(event.data);
    if(message.id&&pending.has(message.id)){
      const {resolve,reject,timer}=pending.get(message.id);
      clearTimeout(timer);pending.delete(message.id);
      if(message.error)reject(Error(message.error.message));else resolve(message.result);
      return;
    }
    if(message.method==='Runtime.exceptionThrown')logs.push('EXCEPTION '+JSON.stringify(message.params.exceptionDetails.exception?.description||message.params.exceptionDetails.text));
    if(message.method==='Runtime.consoleAPICalled'&&['error','warning'].includes(message.params.type))logs.push('CONSOLE '+message.params.args.map(arg=>arg.value||arg.description||'').join(' '));
  });
  await send('Runtime.enable');
  await send('Page.enable');
  await send('Emulation.setDeviceMetricsOverride',{width:1440,height:1000,deviceScaleFactor:1,mobile:false});
  await send('Page.navigate',{url:base});
  await exists('.workbench');
  phase='工作台与设置';
  assert.equal(await js('document.querySelectorAll(".sidebar nav a").length'),4);
  assert.ok(await js('document.querySelector(".workbench").textContent.includes("还没有配置模型服务")'));
  await js('document.querySelector("[data-action=settings]").focus()');
  await click('[data-action=settings]');
  await exists('#model-provider');
  await js(`(()=>{
    const select=document.querySelector('#model-provider');
    select.value='doubao';
    select.dispatchEvent(new Event('change',{bubbles:true}));
  })()`);
  assert.ok(await js('document.querySelector("#model-name").placeholder.includes("方舟")'));
  assert.equal(await js('document.querySelector(".provider-hint").hidden'),false);
  await click('#dialog [data-action=close]');
  await wait(200);
  assert.equal(await js('document.activeElement.dataset.action'),'settings');
  await js('Object.defineProperty(window.crypto,"randomUUID",{value:undefined,configurable:true})');
  assert.equal(await js('typeof crypto.randomUUID'),'undefined');
  phase='缺少 randomUUID 时的新建与向导';

  await action('blank');
  await exists('#draft-heading');
  await js('location.hash="home"');
  await exists('.workbench');
  await click('.workbench-heading [data-action=start]');
  await exists('.wizard');
  assert.equal(await js('document.querySelector(".wizard .steps [aria-current=step]").textContent.includes("1")'),true);
  await js('location.hash="home"');
  await exists('.workbench');
  assert.ok(await js('document.querySelector(".workbench-heading [data-action=start]").textContent.includes("继续填写经历")'));
  phase='续写向导';
  await click('.workbench-heading [data-action=start]');
  await exists('.wizard');
  assert.equal(await js('document.querySelector(".wizard .steps [aria-current=step]").textContent.includes("1")'),true);
  await js('location.hash="home"');
  await exists('.workbench');

  phase='文件夹导入与确认';
  await action('import-folder');
  await exists('#import-files');
  await js(`(()=>{
    const input=document.querySelector('#import-files');
    const dt=new DataTransfer();
    dt.items.add(new File(['校园二手交易原型。我负责访谈和页面设计，完成了交互原型。'],'说明.txt',{type:'text/plain'}));
    input.files=dt.files;
    input.dispatchEvent(new Event('change',{bubbles:true}));
  })()`);
  await wait(150);
  assert.equal(await js(q('[data-action=import-start]')+'.disabled'),false);
  await js(`(()=>{
    window.__resumePollFetch=window.fetch.bind(window);
    window.__pollFailures=0;
    window.fetch=(...args)=>{
      const [url,options={}]=args;
      if((!options.method||options.method==='GET')&&/\\/api\\/imports\\/[^?]+$/.test(String(url))&&window.__pollFailures<2){
        window.__pollFailures+=1;
        return Promise.reject(new TypeError('simulated poll failure'));
      }
      return window.__resumePollFetch(...args);
    };
  })()`);
  await action('import-start');
  await exists('[data-action=import-configure]',30000);
  assert.equal(await js('window.__pollFailures'),2);
  await js('window.fetch=window.__resumePollFetch;delete window.__resumePollFetch;delete window.__pollFailures;');
  assert.ok(await js('document.querySelector(".import-job").textContent.includes("还需要配置模型 API")'));
  await action('import-configure');
  await exists('#model-provider');
  await js(`(()=>{
    document.querySelector('#model-provider').value='custom';
    document.querySelector('#model-base').value=${JSON.stringify(providerBase)};
    document.querySelector('#model-name').value='mock-model';
    document.querySelector('#model-key').value='sk-browser-test';
  })()`);
  await action('test-model-settings');
  await waitForText('#model-feedback','连接成功');
  assert.equal(await js('localStorage.getItem("resume-workshop-v1")'),null);
  await action('settings-return-import');
  await exists('[data-action=import-summarize]');
  await action('import-summarize');
  await exists('[data-action=import-create]');
  assert.equal(providerRequests,2,'一次连接测试加一次确认汇总，不应有额外自动调用');
  assert.equal(await js(q('[data-import-field="0:title"]')+'.value'),'校园二手交易原型');
  assert.equal(await js(q('[data-import-profile="name"]')+'.value'),'林知夏');
  assert.ok(await js('document.querySelector(".import-review").textContent.includes("项目/说明.txt")'));

  phase='生成草稿与内容编辑';
  await action('import-create');
  await exists('#draft-heading');
  const importedDraft=await until(async()=>{
    const data=await (await fetch(base+'/api/workspace')).json();
    return data.data.drafts.find(item=>item.name==='产品实习版');
  });
  assert.match(importedDraft.id,/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  assert.match(importedDraft.entries[0].id,/^[0-9a-f-]{36}$/);
  await js('location.hash="home"');
  await exists('.workbench');
  assert.ok(await js('document.querySelector(".next-list").textContent.includes("核对 1 段未确认经历")'));
  await click('.next-list [data-action="open"][data-id='+JSON.stringify(importedDraft.id+'|entries|'+importedDraft.entries[0].id)+']');
  await exists('.editor-grid');
  assert.ok(await js('location.hash.endsWith('+JSON.stringify('/entries/'+importedDraft.entries[0].id)+')'));
  assert.equal(await js('document.querySelector(".editing h2").textContent'),'校园经历');
  assert.equal(await js('Boolean(document.activeElement.closest("[data-entry]"))'),true);
  await click('[data-action=panel][data-id=entries]');
  await exists('.editing [data-entry]');
  assert.equal(await js('document.querySelector("#draft-heading").textContent'),'产品实习版');
  assert.equal(await js('document.querySelectorAll(".editing [data-entry]").length'),1);
  assert.equal(await js('Boolean(document.querySelector("[data-action=entry-confirm]"))'),true);
  const workspace=await until(async()=>{
    const data=await (await fetch(base+'/api/workspace')).json();
    const draft=data.data.drafts.find(item=>item.name==='产品实习版');
    return draft&&draft.entries[0]?.sourceFile?draft:null;
  });
  assert.equal(workspace.entries[0].confirmed,false);
  assert.equal(workspace.entries[0].sourceFile,'项目/说明.txt');
  assert.equal(workspace.entries[0].start,'2025.09');
  assert.equal(workspace.internships.length,1);
  assert.equal(workspace.internships[0].organization,'校园服务中心');
  assert.deepEqual(workspace.skills,['Figma','用户访谈']);
  assert.deepEqual(workspace.awards,['英语六级']);
  const withWizard=await (await fetch(base+'/api/workspace')).json();
  assert.ok(withWizard.data.wizard,'导入生成新稿不应清空另一个经历向导');

  await action('entry-confirm');
  await until(async()=>{
    const data=await (await fetch(base+'/api/workspace')).json();
    return data.data.drafts.find(item=>item.name==='产品实习版')?.entries[0]?.confirmed;
  });

  await click('[data-action=panel][data-id=internship]');
  await action('internship-add');
  const secondInternship=await js(`[...document.querySelectorAll('.editing [data-internship]')].at(-1).dataset.internship`);
  await setValue(`[data-bind="internship:${secondInternship}:organization"]`,'第二家公司');
  await setValue(`[data-bind="internship:${secondInternship}:role"]`,'设计助理');
  await setValue(`[data-bind="internship:${secondInternship}:start"]`,'2025.10');
  await setValue(`[data-bind="internship:${secondInternship}:end"]`,'2026.01');
  await setValue(`[data-bind="internship:${secondInternship}:text"]`,'负责活动视觉和物料整理。');
  await click('[data-action=panel][data-id=skills]');
  await action('skill-add');
  await setValue('.editing .string-list .compact-edit-row:last-child input','SQL');
  await click('[data-action=panel][data-id=awards]');
  await action('award-add');
  await setValue('.editing .string-list .compact-edit-row:last-child input','校级一等奖学金');
  await click('[data-action=panel][data-id=custom]');
  await action('custom-add');
  const customId=await js(`[...document.querySelectorAll('.editing [data-custom]')].at(-1).dataset.custom`);
  await setValue(`[data-bind="custom:${customId}:title"]`,'科研成果');
  await setValue(`[data-bind="custom:${customId}:text"]`,'参与校园服务研究。');
  await until(async()=>{
    const data=await (await fetch(base+'/api/workspace')).json();
    const draft=data.data.drafts.find(item=>item.name==='产品实习版');
    return draft?.internships?.length===2&&draft.skills?.includes('SQL')&&draft.awards?.includes('校级一等奖学金')&&draft.customSections?.some(item=>item.title==='科研成果');
  });
  phase='JD 匹配与过期';
  await action('jd-match');
  await exists('#jd-text');
  const jdText='岗位职责：负责用户研究、原型设计和数据分析。任职要求：熟悉 Figma、SQL，具备良好的沟通能力和团队协作能力。';
  await setValue('#jd-text',jdText);
  const jdSources=await js('[...document.querySelectorAll("#jd-source option")].map(option=>({value:option.value,text:option.textContent}))');
  const importedSource=jdSources.find(item=>item.text.includes('产品实习版'));
  const otherSource=jdSources.find(item=>item.value!==importedSource.value);
  assert.ok(importedSource&&otherSource,'JD 对话框应能切换两个分析对象');
  await js(`(()=>{const select=document.querySelector('#jd-source');select.value=${JSON.stringify(otherSource.value)};select.dispatchEvent(new Event('change',{bubbles:true}));})()`);
  assert.equal(await js('document.querySelector("#jd-text").value'),jdText);
  await js(`(()=>{const select=document.querySelector('#jd-source');select.value=${JSON.stringify(importedSource.value)};select.dispatchEvent(new Event('change',{bubbles:true}));})()`);
  assert.equal(await js('document.querySelector("#jd-text").value'),jdText);
  await action('jd-analyze');
  await exists('.match-result');
  const matchScore=Number(await js('document.querySelector(".match-score strong").textContent'));
  assert.ok(matchScore>0&&matchScore<100);
  assert.equal(await js('document.querySelector(".match-result").textContent.includes("SQL")'),true);
  await action('close');

  await click('[data-action=panel][data-id=skills]');
  await setValue('.editing .string-list .compact-edit-row input','Figma Pro');
  await until(async()=>{
    const data=await (await fetch(base+'/api/workspace')).json();
    return data.data.drafts.find(item=>item.name==='产品实习版')?.lastMatch?.stale===true;
  });
  await action('jd-match');
  await exists('.match-result');
  assert.ok(await js('document.querySelector(".match-result").textContent.includes("需要重新分析")'));
  await action('jd-analyze');
  await exists('.match-result');
  assert.equal(await js('document.querySelector(".match-result").textContent.includes("需要重新分析")'),false);
  await action('close');

  await until(()=>js('document.querySelector("#save-status").textContent==="已保存"'));
  await js(`(()=>{
    window.__resumeOriginalFetch=window.fetch.bind(window);
    window.fetch=(...args)=>{
      const [url,options={}]=args;
      if(options.method==='PUT'&&String(url).includes('/api/workspace'))return new Promise((resolve,reject)=>setTimeout(()=>window.__resumeOriginalFetch(...args).then(resolve,reject),1200));
      return window.__resumeOriginalFetch(...args);
    };
  })()`);
  await setValue('.editing .string-list .compact-edit-row input','Figma Pro 2');
  await wait(250);
  assert.equal(await js('document.querySelector("#save-status").textContent'),'正在保存…');
  await js('document.dispatchEvent(new KeyboardEvent("keydown",{key:"s",code:"KeyS",ctrlKey:true,bubbles:true,cancelable:true}))');
  await wait(120);
  assert.equal(await js('document.querySelector("#notice").textContent.includes("已保存到本地数据目录")'),false);
  await until(()=>js('document.querySelector("#save-status").textContent==="已保存"'),8000);
  await js('window.fetch=window.__resumeOriginalFetch;delete window.__resumeOriginalFetch;');

  phase='撤销重做';
  await action('undo');
  await until(()=>js('document.querySelector(".editing .string-list .compact-edit-row input").value==="Figma Pro"'));
  await action('redo');
  await until(()=>js('document.querySelector(".editing .string-list .compact-edit-row input").value==="Figma Pro 2"'));
  phase='版本保存';
  const historyBefore=(await (await fetch(base+'/api/workspace')).json()).data.drafts.find(item=>item.id===importedDraft.id).history.length;
  await action('history');
  await exists('[data-bind="history-note"]');
  await action('save-version');
  await until(async()=>{
    const data=await (await fetch(base+'/api/workspace')).json();
    return data.data.drafts.find(item=>item.id===importedDraft.id)?.history?.length>historyBefore;
  });
  await action('close');

  phase='PDF 与 Word 导出';
  const downloadDir=join(dir,'downloads');
  await mkdir(downloadDir,{recursive:true});
  await send('Page.setDownloadBehavior',{behavior:'allow',downloadPath:downloadDir});
  await action('download');
  await exists('#download-preview');
  await action('export');
  const pdfName=await until(async()=>{
    const files=(await readdir(downloadDir)).filter(name=>name.toLowerCase().endsWith('.pdf'));
    return files[0]||null;
  },45000);
  const pdf=await readFile(join(downloadDir,pdfName));
  assert.equal(pdf.subarray(0,5).toString(),'%PDF-');
  const parser=new PDFParse({data:pdf});
  const pdfText=(await parser.getText()).text;
  await parser.destroy();
  assert.match(pdfText,/林知夏/);
  assert.match(pdfText,/校园二手交易原型/);
  await action('export-word');
  const wordName=await until(async()=>{
    const files=(await readdir(downloadDir)).filter(name=>name.toLowerCase().endsWith('.docx'));
    return files[0]||null;
  },20000);
  const word=await readFile(join(downloadDir,wordName));
  assert.equal(word.subarray(0,2).toString(),'PK');
  const wordText=(await mammoth.extractRawText({buffer:word})).value;
  assert.match(wordText,/第二家公司/);
  assert.match(wordText,/科研成果/);
  assert.match(wordText,/英语六级/);
  assert.match(wordText,/SQL/);
  await action('close');
  phase='模板中心（有内容稿）';
  await click('.sidebar nav [href="#templates"]');
  await exists('.template-grid');
  assert.equal(await js('document.querySelector("#template-source").value'),importedDraft.id);
  const productCards=await templateCardsInfo();
  assertTemplateCards(productCards,'有内容稿');
  assert.equal(productCards.some(card=>card.text.includes('图书馆座位预约')),false,'有内容稿不应回退到示例');
  await js('location.hash="home"');
  await exists('.continue-card');
  assert.ok(await js('document.querySelector(".continue-card").textContent.includes("产品实习版")'));
  assert.ok(await js('document.querySelector(".continue-card").textContent.includes("JD 需重新分析")'));
  const blankDraft=(await (await fetch(base+'/api/workspace')).json()).data.drafts.find(item=>!item.profile?.name);
  assert.ok(blankDraft,'应保留空白的测试草稿');
  await js('location.hash='+JSON.stringify('editor/'+blankDraft.id));
  await exists('#draft-heading');
  await action('download');
  await exists('#download-preview');
  assert.equal(await js('document.querySelector("[data-action=export]").disabled'),true);
  assert.equal(await js('document.querySelector("[data-action=export-word]").disabled'),true);
  assert.ok(await js('document.querySelector(".dialog-content .warning").textContent.includes("请填写姓名")'));
  await action('close');
  phase='模板中心（空稿回退）';
  await click('.sidebar nav [href="#templates"]');
  await exists('.template-grid');
  assert.equal(await js('document.querySelector("#template-source").value'),blankDraft.id);
  assert.ok(await js('document.querySelector("#template-source").selectedOptions[0].textContent.includes("空稿，示例预览")'));
  assertTemplateCards(await templateCardsInfo(),'空稿示例');
  await js(`(()=>{const select=document.querySelector('#template-source');select.value='';select.dispatchEvent(new Event('change',{bubbles:true}));})()`);
  assertTemplateCards(await templateCardsInfo(),'示例源');
  await js(`(()=>{const select=document.querySelector('#template-source');select.value=${JSON.stringify(blankDraft.id)};select.dispatchEvent(new Event('change',{bubbles:true}));})()`);
  assertTemplateCards(await templateCardsInfo(),'空稿回选');
  const secondTemplateId=await js('document.querySelectorAll(".template-card")[1].dataset.id');
  await click('.template-card:nth-child(2)');
  await exists('#template-preview .resume-page');
  assert.ok(await js('document.querySelector("#template-preview .resume-page").textContent.includes("林知夏")'));
  assert.ok(await js('document.querySelector(".dialog-content .warning").textContent.includes("当前稿为空")'));
  await action('template-zoom');
  assert.equal(await js('document.querySelector("[data-action=template-zoom]").getAttribute("aria-pressed")'),'true');
  await action('apply-template');
  await exists('#draft-heading');
  const blankAfterApply=await until(async()=>{
    const data=await (await fetch(base+'/api/workspace')).json();
    const item=data.data.drafts.find(draft=>draft.id===blankDraft.id);
    return item?.template===secondTemplateId?item:null;
  });
  assert.equal(blankAfterApply.entries.length,0,'空稿应用模板不应写入示例经历');
  assert.equal(blankAfterApply.profile.name,'','空稿应用模板不应写入示例姓名');
  assert.equal(blankAfterApply.profile.contact,'','空稿应用模板不应写入示例联系方式');
  assert.equal(blankAfterApply.template,secondTemplateId);
  await js('location.hash="home"');
  await exists('.continue-card');
  phase='模板中心（工作台直达）';
  await click('.sidebar nav [href="#templates"]');
  await exists('.template-grid');
  assert.equal(await js('document.querySelector("#template-source").value'),'');
  assertTemplateCards(await templateCardsInfo(),'工作台直达示例');

  await send('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
  await js('location.hash="home"');
  await exists('.workbench');
  await wait(300);
  assert.equal(await js('document.documentElement.scrollWidth<=innerWidth'),true);
  await screenshot('mobile-home');
  await click('.continue-card [data-action=open]');
  await exists('.editor-grid');
  await wait(300);
  assert.equal(await js('document.documentElement.scrollWidth<=innerWidth'),true);
  assert.equal(await js('document.querySelector(".editing").clientWidth>0'),true);

  for (const [width,height,mobile] of [[1440,900,false],[1280,720,false],[1152,720,false],[1024,768,false],[960,600,false],[853,480,false],[768,1024,false],[390,844,true],[360,800,true]]) {
    await send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile});
    await js('location.hash="home"');
    await exists('.workbench');
    await wait(180);
    assert.equal(await js('document.documentElement.scrollWidth<=innerWidth'),true,`workbench 在 ${width}px 下横向溢出`);
    await click('.continue-card [data-action=open]');
    await exists('.editor-grid');
    await wait(120);
    assert.equal(await js('document.documentElement.scrollWidth<=innerWidth'),true,`editor 在 ${width}px 下横向溢出`);
    assert.equal(await js('document.querySelector(".editing").clientWidth>0'),true,`${width}px 下编辑区不可见`);
  }
  await screenshot('mobile-360');
  phase='模板中心（移动端）';
  await click('.sidebar nav [href="#templates"]');
  await exists('.template-grid');
  await wait(200);
  assert.equal(await js('document.documentElement.scrollWidth<=innerWidth'),true);
  assertTemplateCards(await templateCardsInfo(),'移动端模板');
  await screenshot('mobile-templates');
  await js('location.hash="home"');
  await exists('.workbench');
  await send('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:1});
  const touchPoint=await clickPoint('.continue-card [data-action=open]');
  await send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:touchPoint.x,y:touchPoint.y,radiusX:1,radiusY:1,force:1,id:1}]});
  await wait(80);
  await send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  await exists('.editor-grid');
  await send('Emulation.setTouchEmulationEnabled',{enabled:false});
  await send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});
  assert.equal(await js('getComputedStyle(document.querySelector(".button")).transitionDuration'),'0s');

  await send('Emulation.setDeviceMetricsOverride',{width:1280,height:800,deviceScaleFactor:1,mobile:false});
  await js('location.hash="home"');
  await exists('.workbench');
  providerDelay=3000;
  await click('[data-action=settings]');
  await exists('#model-provider');
  await action('test-model-settings');
  await waitForText('#model-feedback','正在测试连接');
  await click('#dialog [data-action=close]');
  await wait(4000);
  assert.equal(await js('document.querySelector("#dialog").open'),false,'延迟返回的设置测试结果不应重新打开弹窗');
  providerDelay=0;

  await js('document.querySelector("[data-action=settings]").focus()');
  await send('Input.dispatchKeyEvent',{type:'keyDown',key:'Enter',code:'Enter',windowsVirtualKeyCode:13});
  await send('Input.dispatchKeyEvent',{type:'keyUp',key:'Enter',code:'Enter',windowsVirtualKeyCode:13});
  await exists('#model-provider');
  await js('document.querySelector("#dialog [data-action=close]").focus()');
  await send('Input.dispatchKeyEvent',{type:'keyDown',key:'Enter',code:'Enter',windowsVirtualKeyCode:13});
  await send('Input.dispatchKeyEvent',{type:'keyUp',key:'Enter',code:'Enter',windowsVirtualKeyCode:13});
  await until(()=>js('!document.querySelector("#dialog").open'));

  await js('location.hash='+JSON.stringify('editor/'+importedDraft.id+'/shapes'));
  await exists('.editor-grid');
  await action('shape-add');
  const shapeId=await js('[...document.querySelectorAll(".editing .shape-detail")].at(-1).id.replace(/^shape-/,"")');
  await setValue('[data-bind="shape:'+shapeId+':page"]','99');
  await action('download');
  await exists('#download-preview');
  assert.ok(await js('document.querySelector(".dialog-content").textContent.includes("超出页面")'));
  assert.equal(await js('document.querySelector("[data-action=export-word]").disabled'),false,'版式警告不应阻塞 Word');
  assert.equal(await js('document.querySelector("[data-action=export]").disabled'),true);
  assert.equal(await js('document.querySelector("[data-action=print]").disabled'),true);
  await action('close');
  await action('shape-remove');

  assert.deepEqual(logs,[],logs.join('\n'));
  phase='模板预览失败隔离';
  await js(`(()=>{
    window.__resumeReplaceChildren=Element.prototype.replaceChildren;
    let failed=false;
    Element.prototype.replaceChildren=function(...args){
      if(!failed&&this.classList?.contains('template-sheet')){
        failed=true;
        throw new Error('simulated template failure');
      }
      return window.__resumeReplaceChildren.apply(this,args);
    };
  })()`);
  await click('.sidebar nav [href="#templates"]');
  await exists('.template-grid');
  await exists('.template-error');
  const failedCards=await templateCardsInfo();
  assert.equal(failedCards[0].action,'template-retry');
  assert.ok(failedCards[0].text.includes('预览生成失败'));
  assert.ok(failedCards[1].content>0&&failedCards[2].content>0,'单张失败不应拖空其他模板');
  assert.ok(failedCards[1].scale>0&&failedCards[2].scale>0);
  await js('Element.prototype.replaceChildren=window.__resumeReplaceChildren;delete window.__resumeReplaceChildren;');
  const templateFailureLogs=logs.splice(0);
  assert.equal(templateFailureLogs.length,1,templateFailureLogs.join('\n'));
  assert.match(templateFailureLogs[0],/Template preview failed/);
  await click('.template-card');
  await until(async()=>{
    const cards=await templateCardsInfo();
    return cards.length===3&&cards.every(card=>card.action==='template-preview'&&card.content>0&&card.width>0&&card.scale>0);
  });

  phase='未知 action 反馈';
  assert.deepEqual(logs,[],logs.join('\n'));
  await js(`(()=>{
    const button=document.createElement('button');
    button.id='unknown-action-test';
    button.type='button';
    button.dataset.action='not-registered';
    button.textContent='未知动作';
    button.style.position='fixed';
    button.style.left='12px';
    button.style.top='12px';
    button.style.zIndex='99999';
    document.body.append(button);
  })()`);
  await click('#unknown-action-test');
  await waitForText('#notice','此功能暂不可用');
  await js('document.querySelector("#unknown-action-test")?.remove()');
  const unknownLogs=logs.splice(0);
  assert.equal(unknownLogs.length,1,unknownLogs.join('\n'));
  assert.match(unknownLogs[0],/Unknown action: not-registered/);

  phase='复制与资料库新增';
  await click('.sidebar nav [href="#resumes"]');
  await exists('.resumes-page');
  await click('[data-action="copy"][data-id='+JSON.stringify(importedDraft.id)+']');
  await exists('[data-bind="copy-name"]');
  await setValue('[data-bind="copy-name"]','复制兼容验证');
  await action('copy-confirm');
  await exists('#draft-heading');
  const copied=await until(async()=>{
    const data=await (await fetch(base+'/api/workspace')).json();
    return data.data.drafts.find(item=>item.name==='复制兼容验证');
  });
  assert.ok(copied.id);
  await click('.sidebar nav [href="#library"]');
  await exists('.library');
  const libraryBefore=(await (await fetch(base+'/api/workspace')).json()).data.library.length;
  await click('[data-action="library-new"]');
  await exists('[data-bind="l:raw"]');
  await setValue('[data-bind="l:raw"]','负责图书馆座位预约项目的用户访谈，并整理改进建议。');
  await action('library-save');
  await until(async()=>{
    const data=await (await fetch(base+'/api/workspace')).json();
    return data.data.library.length>libraryBefore&&data.data.library.some(item=>item.raw.includes('图书馆座位预约'));
  });

  assert.deepEqual(logs,[],logs.join('\n'));
  console.log('浏览器验收通过：缺少 randomUUID、三套模板内容/尺寸/切换/放大/应用、单卡失败隔离、向导续写、撤销重做、版本保存、复制、资料库新增、真实鼠标/触摸、延迟响应与轮询重试、导入确认和向导保留、下一步定位、扩展导入历史、JD 过期重算、保存状态、Word/PDF 条件导出、多断点布局、键盘焦点与减少动态效果。');
} catch (error) {
  console.error('浏览器验收失败（阶段：'+phase+'）：'+error.message);
  if(browserExit)console.error('浏览器退出：'+JSON.stringify(browserExit));
  console.error(safeStack(error));
  if(logs.length)console.error('页面日志：\n'+logs.slice(-20).join('\n'));
  if(browserErr.trim())console.error('浏览器 stderr：\n'+browserErr.slice(-2000));
  if(serverErr.trim())console.error('服务 stderr：\n'+serverErr.slice(-2000));
  try {if(ws)await screenshot('failure');} catch {}
  throw error;
} finally {
  try {ws?.close();} catch {}
  if (browser?.pid && process.platform==='win32') {
    try {spawn('taskkill',['/pid',String(browser.pid),'/T','/F'],{windowsHide:true,stdio:'ignore'});} catch {}
  } else {try {browser?.kill();} catch {}}
  try {server?.kill();} catch {}
  try {provider?.close();} catch {}
  await rm(dir,{recursive:true,force:true,maxRetries:3,retryDelay:200}).catch(()=>{});
}
