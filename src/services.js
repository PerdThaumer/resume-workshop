import {esc,icon} from './ui.js';
import {uid,readStorage,draft as blankDraft,copy,types,organize,sections,fields,templates} from './model.js';
import {contentBlocks,paginate,showPages} from './preview.js';
import {material,proposal} from './interview.js';

async function request(path,data={},signal){
  const res=await fetch('/api/'+path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data),signal});
  const reply=await res.json();
  if(!res.ok)throw Error(reply.error);
  return reply;
}
export const session=await request('session').catch(()=>({offline:true}));
const channel=new BroadcastChannel('workshop-account');
let pending=Promise.resolve(), dirty=0, failure,failedBase;
export async function retryPersist(data,onError){
  await pending;
  if(!failure)return true;
  const remote=await request('session');
  if(remote.id!==session.id)throw Error('账号已变更，请先下载备份。');
  const latest=remote.raw?JSON.parse(remote.raw).revision:undefined;
  if(latest!==failedBase&&latest!==failure.revision)throw Error('另一窗口已有新版本，请先下载备份，再载入最新资料。');
  failure=null;
  return persist(data,latest,onError);
}
export function persist(data,previous,onError){
  const snapshot=structuredClone(data);
  dirty++;
  pending=pending.then(async()=>{
    if(failure)return;
    try{await request('save',{id:session.id,previous,data:snapshot});}
    catch(e){failedBase=previous;failure=e;failure.revision=snapshot.revision;onError('账号资料未保存。'+e.message);}
  }).finally(()=>dirty--);
  return pending.then(()=>!failure);
}
window.addEventListener('beforeunload',e=>{if(dirty){e.preventDefault();e.returnValue=true;}});
function home(){
  if(session.id)clearAccountChats();
  history.replaceState(null,'','#home');
  location.reload();
}
channel.onmessage=()=>{if(session.id)home();};
window.addEventListener('pageshow',e=>{if(e.persisted)location.reload();});

const box=document.createElement('dialog');
box.id='services';
box.setAttribute('aria-labelledby','service-title');
document.body.append(box);
const find=s=>box.querySelector(s);
const control=(label,action,kind='text')=>`<button type="button" class="button ${kind}" data-service="${action}">${label}</button>`;
const error=msg=>{
  const el=find('[role=alert]');
  el.textContent=msg;
  if(msg)el.scrollIntoView({block:'nearest'});
};
function show(title,content){
  controller?.abort();
  box.classList.remove('interview');
  box.innerHTML=`<div class="dialog-head"><h2 id="service-title">${title}</h2><button class="icon-button" aria-label="关闭" data-service="dismiss">${icon('close')}</button></div><div class="dialog-content">${content}<p role="alert"></p></div>`;
  if(!box.open)box.showModal();
  box.scrollTop=0;
}
const guest=()=>readStorage({getItem:k=>localStorage.getItem(k)});
function account(mode){
  if(session.offline)return show('无法连接账号服务','<p>请启动新版简历工坊服务后刷新页面。</p>');
  if(session.id&&mode!=='delete'){
    const g=guest().data;
    const canImport=!session.raw&&(g.drafts.length||g.library.length||g.custom.length||g.wizard||g.trash?.length);
    show('我的账号',`<h3>${esc(session.email)}</h3><p>简历、经历、版本和模板保存在这台电脑的账号中。退出后回到访客空间。</p>
      ${canImport?'<p>可以一次性复制此浏览器的访客资料，原件仍会保留。请确认资料属于你。</p>'+control('复制访客资料到账号','import','outline'):''}
      <div class="dialog-actions">${control('注销账号','delete','text delete-link')}${control('退出登录','logout','outline')}</div>`);
    return;
  }
  const deleting=mode==='delete',register=mode==='register';
  const title=deleting?'注销账号':register?'注册账号':'登录';
  show(title,`<p>${deleting?'将永久删除 '+esc(session.email)+' 的所有简历、历史版本、经历、模板和已保存的 API 密钥，其他登录会话也将失效。访客资料不受影响。':register?'邮箱作为本机账号名，无需验证码。注册后进入独立空间。':'登录后使用账号中的简历，原有访客资料仍保留在浏览器。'}</p>
    <form id="account-form" data-mode="${mode}">
    ${deleting?'':'<label class="field">邮箱<input name="email" type="email" autocomplete="username" maxlength="254" required></label>'}
    <label class="field">密码<input name="password" type="password" minlength="10" maxlength="128" required placeholder="至少 10 位" autocomplete="${register?'new-password':'current-password'}"></label>
    ${deleting?'<label><input type="checkbox" required> 我确认永久删除账号及其资料</label>':''}
    <div class="dialog-actions">${deleting?control('取消','dismiss'):register?control('已有账号，登录','login'):control('注册账号','register')}
    <button class="button ${deleting?'delete-confirm':'primary'}" type="submit">${deleting?'永久注销':title}</button></div></form>`);
  find('input').focus();
}
let working=false;
async function auth(path,values={}){
  if(working)return;
  working=true;
  box.querySelectorAll('button').forEach(b=>b.disabled=true);
  try{
    await pending;
    if(failure&&path!=='logout'&&path!=='delete')throw failure;
    if(path==='import'){
      const g=guest();
      if(g.error)throw Error(g.error);
      await request('save',{id:session.id,data:{...g.data,revision:uid()}});
    }else await request(path,{...values,id:session.id});
    channel.postMessage('changed');
    home();
  }catch(e){error(e.message);box.querySelectorAll('button').forEach(b=>b.disabled=false);}
  finally{working=false;}
}
box.onsubmit=e=>{e.preventDefault();auth(e.target.dataset.mode,Object.fromEntries(new FormData(e.target)));};
box.oncancel=e=>{if(working)e.preventDefault();};

const tasks={explore:'挖掘经历细节',polish:'润色正文',summary:'撰写个人简介',direction:'分析求职方向',match:'匹配岗位',layout:'建议版式与顺序',check:'投递前检查'};
const models={DeepSeek:'deepseek-v4-flash',OpenAI:'gpt-4o-mini'};
if(session.extended){
  Object.assign(models,{'豆包':'doubao-seed-1-6-250615',Ollama:'qwen3:8b'});
  if(session.custom)models['自定义']='';
  if(session.shared)models['共享服务']=session.shared;
}
let provider=session.saved?.[0]?.provider||(session.shared?'共享服务':'DeepSeek'),model=session.saved?.[0]?.model||models[provider],secret='',target,controller;
const cached=()=>session.saved?.find(item=>item.provider===provider);
const managed=()=>['共享服务','Ollama'].includes(provider);
const ready=()=>Boolean(managed()||secret||cached());
export function modelAccess(){
  return {provider,model,...access()};
}
function showStorage(data,area){
  const format=n=>n<1024?n+' B':n<1048576?(n/1024).toFixed(1)+' KB':(n/1048576).toFixed(2)+' MB';
  const size=value=>new Blob([JSON.stringify(value)]).size;
  const versions=data.drafts.flatMap(r=>r.history);
  const trash=data.trash||[];
  const files=(data.imports||[]).flatMap(j=>j.files||[]).filter(f=>f.source);
  const usage=items=>items.length?format(size(items)):'0 B';
  area.innerHTML=`<summary>工作区数据约 ${format(size(data))} · 查看占用</summary>
    <p>历史版本（${versions.length}）　${usage(versions)}</p>
    <p>回收站（${trash.length}）　${usage(trash)}</p>
    <p>导入记录　${usage(data.imports||[])}</p>
    <p data-source-usage>另存原件　${files.length} 份</p>
    <small>按工作区 JSON 估算，原件单独统计。清理回收站前请先恢复需要保留的稿件。</small>`;
  if(session.id){
    const label=area.querySelector('[data-source-usage]');
    request('storage',{id:session.id}).then(r=>{
      label.textContent='另存原件（'+r.files+'）　'+format(r.bytes)+'（加密后）';
    }).catch(()=>{label.textContent+=' · 暂时无法统计大小';});
  }
}
export function configure(options={}){
  const {data,download,restore}=options;
  const sections=[['model','模型服务','chat'],['data','备份与恢复','folder']];
  const modelPane=settings()+'<div class="dialog-actions">'+control('应用并关闭','apply-settings','primary')+'</div>';
  if(!data)show('模型与密钥',modelPane);
  else{
    show('设置',`<div class="preferences">
      <nav aria-label="设置类别">${sections.map(([id,label,symbol])=>`<button data-pref="${id}" aria-pressed="${id==='model'}">${icon(symbol,18)}${label}</button>`).join('')}</nav>
      <section data-pane="model"><h3>模型服务</h3><p>用于对话起草、材料汇总和内容修改。手动编辑与岗位关键词分析无需密钥。</p>${modelPane}</section>
      <section data-pane="data" hidden><h3>备份与恢复</h3>
        ${session.id?'':'<p>访客资料保存在当前浏览器。切换设备、端口或清除网站数据前，请先下载备份。</p>'}
        <dl>${[['简历',data.drafts.length],['经历',data.library.length],['自定义模板',data.custom.length]].map(([label,count])=>`<div><dt>${label}</dt><dd>${count}</dd></div>`).join('')}</dl>
        <details class="storage-usage"></details>
        <p>备份包含简历、版本、经历、模板和填写进度，不含回收站、密钥、导入任务与原文件。请妥善保管个人资料。</p>
        <button class="button primary" data-download>下载备份</button>
        <h4>从备份合并</h4><p>选取 JSON 文件，核对差异后再决定保留、另存或替换。</p>
        <button class="button outline" data-restore>选择备份文件</button></section></div>`);
    for(const item of box.querySelectorAll('[data-pref]'))item.onclick=()=>{
      for(const tab of box.querySelectorAll('[data-pref]'))tab.setAttribute('aria-pressed',String(tab===item));
      for(const pane of box.querySelectorAll('[data-pane]'))pane.hidden=pane.dataset.pane!==item.dataset.pref;
      if(item.dataset.pref==='data')showStorage(data,find('.storage-usage'));
      error('');
    };
    find('[data-download]').onclick=download;
    find('[data-restore]').onclick=()=>restore(()=>box.close(),error);
  }
  wireSettings();find('.credentials').open=true;
  if(data)find('.advanced-model').open=true;
}

const access=()=>managed()?{}:secret?{key:secret}:{id:session.id,saved:true};
const keyTitle=()=>managed()?provider:provider+(secret?' · 本页密钥':cached()?' · 账号密钥':' · 设置密钥');
const options=list=>Object.entries(list).map(([k,v])=>`<option value="${k}">${v}</option>`).join('');
function settings(){
  return `
    <details class="credentials" ${ready()?'':'open'}><summary>${keyTitle()}</summary>
    <div class="form-grid"><label class="field">服务商<select id="ai-provider">${options(Object.fromEntries(Object.keys(models).map(k=>[k,k])))}</select></label>
    <details class="advanced-model"><summary>高级设置</summary><label class="field">模型名称<input id="ai-model" value="${esc(model)}"></label></details></div>
    <label class="field">API Key<input id="ai-key" type="password" autocomplete="off" placeholder="填写自己的密钥"></label>
    <p class="key-info" aria-live="polite"></p>
    <details class="key-help"><summary>如何获取密钥？</summary><p>登录所选服务商的开发者平台，在 API Keys 页面创建密钥并核对计费设置。密钥只在创建时展示，请妥善保管。</p></details>
    <div class="actions wrap key-actions"></div><p aria-live="assertive" class="key-error"></p></details>`;
}
function keyOptions(){
  const exists=cached();
  find('.credentials summary').textContent=keyTitle();
  find('#ai-key').placeholder=exists?'留空使用账号密钥，输入新密钥可替换':'填写自己的密钥';
  find('.key-info').textContent=exists?'已加密保存到本机账号。移除后，其他登录窗口也将无法继续使用该密钥。':
    session.id?'默认仅本页使用。保存到账号后，下次登录会自动使用该密钥和模型。':'访客密钥刷新后清除。登录后可选择保存到本机账号。';
  find('.key-actions').innerHTML=(session.id?control(exists?'替换账号密钥':'保存到账号','save-key','primary'):'')+
    (find('[data-service=apply-settings]')?'':control('本页使用','remember','outline'))+(exists?control('移除账号密钥','remove-key','text delete-link'):control('清除密钥','forget'));
  find('#ai-key').closest('label').hidden=managed();
  if(find('.preferences')&&provider==='豆包')find('.key-info').textContent+=' 豆包请填写火山方舟模型名称或接入点 ID。';
  find('.advanced-model').open=!!find('.preferences')||['豆包','自定义','Ollama'].includes(provider);
  find('#ai-model').disabled=provider==='共享服务';
  if(managed()){
    find('.key-info').textContent=provider==='共享服务'?'由部署者提供，使用共享额度。':'使用服务所在电脑的 Ollama，无需密钥。';
    find('.key-actions').innerHTML='';
  }
  if(session.extended){
    const test=document.createElement('button');
    test.className='button outline';test.type='button';test.textContent='测试连接';
    find('.key-actions').append(test);
    test.onclick=async()=>{
      const info=find('.key-error');
      test.disabled=true;info.textContent='正在测试…';
      try{
        const key=find('#ai-key').value.trim();
        const r=await request('connect',{...modelAccess(),model:find('#ai-model').value.trim(),...(key?{saved:false,key}:{})});
        if(test.isConnected){find('.key-info').textContent=r.message;info.textContent='';}
      }catch(e){if(test.isConnected)info.textContent=e.message;}
      finally{test.disabled=false;}
    };
  }
  find('.key-error').textContent='';
}
async function storeKey(remove){
  const input=find('#ai-key'),value=input.value.trim(),name=find('#ai-model').value.trim();
  if(!remove&&(!value||!name)){
    find('.key-error').textContent='请填写模型名称和新的 API Key。';
    return input.focus();
  }
  const busyControls=box.querySelectorAll('input:enabled,select:enabled,button:enabled,textarea:enabled');
  busyControls.forEach(el=>el.disabled=true);
  working=true;
  try{
    const result=await request('credential',{id:session.id,provider,...(remove?{remove:true}:{key:value,model:name})});
    session.saved=result.saved;
    secret='';model=remove?models[provider]:name;
    if(!input.isConnected)return;
    input.value='';find('#ai-model').value=model;
    keyOptions();
    find('.key-info').textContent=remove?'已从本机账号移除 '+provider+' 密钥。':'已保存到本机账号，下次登录时自动使用。';
  }catch(e){if(input.isConnected)find('.key-error').textContent=e.message;}
  finally{working=false;busyControls.forEach(el=>el.disabled=false);}
}
export function reviewJob(source,job){
  assistant(source,'match');
  find('#ai-job').value=job;
}
function assistant(source,task,field){
  target=field;
  show('AI 助手',settings()+`
    <label class="field">希望 AI 做什么<select id="ai-task">${options(tasks)}</select></label>
    <label class="field">发送材料（可修改）<textarea id="ai-source" rows="6" maxlength="20000" placeholder="输入经历、技能或希望解决的问题">${esc(source)}</textarea></label>
    <label class="field">目标岗位或职位描述（选填）<textarea rows="2" maxlength="3500" id="ai-job"></textarea></label>
    <p>仅发送上方材料与岗位描述。请先移除敏感信息，服务商可能按用量收费。</p>
    <div class="dialog-actions">${control('取消','dismiss','outline')}${control('发送给 '+provider,'generate','primary')}</div>
    <div id="ai-result" hidden><label class="field">建议稿 · 请核对事实与数字<textarea rows="7" id="ai-output"></textarea></label>
    <div class="actions wrap">${control('复制','copy','outline')}${field?control('替换当前段落','apply','primary'):''}</div></div>`);
  find('#ai-task').value=task;
  wireSettings();
}
function wireSettings(){
  keyOptions();
  find('#ai-provider').value=provider;
  find('#ai-key').value=secret;
  find('#ai-provider').onchange=e=>{
    provider=e.target.value;secret='';model=cached()?.model||models[provider];
    keyOptions();
    find('#ai-key').value='';find('#ai-model').value=model;
    const send=find('[data-service=generate]');
    if(send)send.textContent='发送给 '+provider;
    if(find('#interview-provider'))find('#interview-provider').textContent=provider;
  };
}
async function generate(btn){
  secret=find('#ai-key').value.trim();model=find('#ai-model').value.trim();
  const task=find('#ai-task').value,job=find('#ai-job').value.trim();
  const text=find('#ai-source').value.trim()+(job?'\n目标岗位与要求\n'+job:'');
  if(!ready()||!model){find('details').open=true;return error('请填写模型和 API Key。');}
  if(!text.trim()||text.length>24000)return error('请提供材料，总长度不超过 24000 字。');
  error('');find('#ai-result').hidden=true;
  controller=new AbortController();
  const signal=controller.signal;
  btn.textContent='生成中…';btn.setAttribute('aria-busy','true');
  box.querySelectorAll('input,select,textarea,button:not([data-service=dismiss])').forEach(el=>el.disabled=true);
  try{
    const reply=await request('ai',{provider,model,...access(),text,task},signal);
    if(signal.aborted)return;
    find('#ai-output').value=reply.text;
    find('#ai-result').hidden=false;
    const apply=find('[data-service=apply]');
    if(apply)apply.hidden=!['summary','polish'].includes(task);
    find('#ai-result').scrollIntoView({block:'nearest'});
  }catch(e){if(!signal.aborted){find('details').open=true;error(e.message);}}
  finally{if(!signal.aborted){
    btn.removeAttribute('aria-busy');btn.textContent='发送给 '+provider;
    box.querySelectorAll('input,select,textarea,button').forEach(el=>el.disabled=false);
  }}
}
// Only replay validated changes. Never persist a source resume, history or API settings here.
const chatPrefix=(window.Pocket?'workshop-chat-v1:':'workshop-chat-v2:')+(session.id||'guest')+':';
const chatKey=source=>chatPrefix+(source?.id||'new');
function clearAccountChats(){
  try{for(const key of Object.keys(sessionStorage))if(key.startsWith(chatPrefix))sessionStorage.removeItem(key);}catch{}
}
export function discardInterview(source){
  conversations.delete(source||newSession);
  try{sessionStorage.removeItem(chatKey(source));}catch{}
}
function settingsOf(c){
  return {answer:c.answer,picks:c.picks,direction:c.draft.profile.target,template:c.draft.template,changed:c.changed};
}
function saveChat(c){
  if(!c)return;
  try{
    const turns=c.turns.map(t=>({before:settingsOf(t.before),answer:t.answer,reply:t.reply}));
    if(!turns.length&&!c.answer&&!c.picks.length&&!c.changed)sessionStorage.removeItem(chatKey(c.source));
    else sessionStorage.setItem(chatKey(c.source),JSON.stringify({updated:c.updated,turns,current:settingsOf(c)}));
  }catch{
    const status=find('.chat-storage');
    if(status)status.textContent='暂存失败，请在刷新前采用初稿。';
  }
}
function restoreOptions(c,state){
  if(typeof state.direction!=='string'||typeof state.answer!=='string'||!Array.isArray(state.picks))throw Error();
  c.answer=state.answer;c.picks=state.picks;c.changed=!!state.changed;
  c.draft.profile.target=state.direction;
  const template=templates.find(t=>t.id===state.template);
  if(template&&template.id!==c.draft.template){c.draft.template=template.id;c.draft.style={...template};}
}
function addReply(c,answer,reply){
  const next=proposal(c.draft,reply);
  const {turns,source,...before}=c;
  turns.push({question:c.question,answer,reply,before});
  Object.assign(c,next,{answer:'',picks:[],changed:c.changed||next.touched.length>0});
}
function resumeChat(initial){
  try{
    const saved=JSON.parse(sessionStorage.getItem(chatKey(initial.source)));
    if(!saved)return initial;
    if(saved.updated!==initial.updated){discardInterview(initial.source);return initial;}
    const c={...initial,draft:copy(initial.draft),turns:[]};
    for(const turn of saved.turns){
      restoreOptions(c,turn.before);
      addReply(c,turn.answer,turn.reply);
    }
    restoreOptions(c,saved.current);
    return c;
  }catch{return initial;}
}
let chat,acceptDraft,library=()=>[];
const newSession={};
const conversations=new WeakMap();
export function onInterviewAccepted(callback){acceptDraft=callback;}
function interview(source){
  chat=conversations.get(source||newSession);
  if(!chat||chat.updated!==source?.updated){
    chat={source,updated:source?.updated,draft:source?copy(source):blankDraft('对话初稿'),
      turns:[],picks:[],answer:'',directions:[],note:'',question:source?'你想先改哪里？也可以让我通读一遍，找出最值得补充的细节。':'最近做过哪件事？课堂作业、社团分工，帮同学解决的小问题都可以。',changed:false};
    chat=resumeChat(chat);
    conversations.set(source||newSession,chat);
  }
  paintChat();
}
function proof(){
  const area=find('#interview-paper');
  if(!area||!box.open)return;
  const result=paginate(chat.draft);
  const empty=!result.pages.querySelector('.resume-header,.resume-block,.resume-shape');
  find('#proof-title').textContent=empty?'简历初稿':'简历初稿 · '+result.count+' 页';
  const fit=find('[data-service=proof-fit]');
  fit.hidden=empty;
  if(empty)area.innerHTML=`<div class="proof-empty">${icon('logo',38)}<strong>你的第一段经历会出现在这里</strong><p>可以先聊一件小事。姓名和联系方式留到编辑时再填。</p></div>`;
  else {
    showPages(area,result);
    const height=area.querySelector('.paper-frame').offsetHeight;
    if(chat.fit && height)showPages(area,result,Math.min(1,Math.max(150,area.clientHeight-62)/height));
  }
  find('[data-service=accept-chat]').disabled=empty||!chat.changed;
  for(const block of area.querySelectorAll('[data-section]')){
    if(chat.touched?.includes(sections[block.dataset.section]))block.classList.add('chat-change');
  }
}
function paintChat(){
  const c=chat;
  const target=c.draft.profile.target;
  const directions=[...new Set([...c.directions,target].filter(Boolean))];
  show(c.source?'对话修改简历':'AI 带我写',`
    <div class="interview-grid" data-view="chat">
      <div class="chat-switch" role="group" aria-label="对话视图">
        <button data-service="switch-chat" data-view="chat" aria-pressed="true">对话</button>
        <button data-service="switch-chat" data-view="proof" aria-pressed="false">初稿预览</button>
      </div><div class="conversation">
      <div class="chat-tools">${settings()}
      ${library().length?`<details class="chat-library"><summary>引用经历资料</summary>
        ${library().map(item=>`<label><input type="checkbox" value="${esc(item.id)}" ${c.picks.includes(item.id)?'checked':''}><span>${esc(item.title||types[item.type])} · ${esc(item.raw.slice(0,80))}</span></label>`).join('')}</details>`:''}
      ${c.turns.length?`<details class="turns"><summary>已聊 ${c.turns.length} 轮 · 查看记录</summary>${c.turns.map(t=>`<p>${esc(t.question)}</p><p>${esc(t.answer)}</p>`).join('')}</details>`:''}
      </div>
      ${c.turns.length?`<div class="recent-turns">${c.turns.slice(-2).map(turn=>`<div><p>${esc(turn.question)}</p><p>${esc(turn.answer)}</p></div>`).join('')}</div>`:''}
      <div aria-live="polite" class="chat-prompt">
        ${c.note?`<p class="chat-note">${esc(c.note)}</p>`:''}
        <label class="field"><strong>${esc(c.question||'还有哪些细节要补充或修改？')}</strong>
        <textarea rows="3" id="interview-answer" maxlength="3500" placeholder="说一句就可以，也可以先让我提问。">${esc(c.answer)}</textarea></label>
      </div>
      <div class="actions wrap">
        ${control('发送回答','respond','primary')}
        ${control(c.turns.length?'换个问题':c.source?'帮我检查':'不知道怎么写','skip-chat','outline')}
        ${c.turns.length?control('整理并检查','finish-chat','text'):''}
      </div>
      ${directions.length?`<fieldset class="choices"><legend>求职方向（选填）</legend>
        ${['',...directions].map(d=>`<button type="button" data-service="direction" data-value="${esc(d)}" aria-pressed="${target===d}">${esc(d||'暂不确定')}</button>`).join('')}</fieldset>`:''}
      <details class="context"><summary>查看将发送的内容</summary><pre></pre></details>
      <p class="disclosure">回答、勾选资料、对话和简历正文将发给 <span id="interview-provider">${provider}</span>，可能产生费用。请勿提供敏感信息。<span class="chat-storage" role="status">本标签页刷新可恢复对话。修改原稿后需重新开始。</span></p>
      <div class="chat-options">${control('清除对话','clear-chat','text delete-link')}${c.source?control('单项工具与检查','chat-tools'):!ready()?control('改为手动填写','manual-start'):''}</div>
      ${c.turns.length?control('退回上一轮','rewind','text'):''}
    </div>
    <section class="chat-proof">
      <div class="section-head"><h3 id="proof-title">简历初稿</h3>
      <div class="actions wrap">${c.layout&&c.layout.id!==c.draft.template?control('试用'+c.layout.name,'suggest-layout','text'):''}
      ${control(c.fit?'适合宽度':'查看整页','proof-fit')}</div></div>
      <div id="interview-paper" class="preview-scroll"></div>
      <p>${c.touched?.length?'本轮修改了'+esc(c.touched.join('、'))+'。':''}请核对事实和数字，确认后再采用。</p>
      ${control(c.source?'应用修改':'采用初稿并编辑','accept-chat','primary')}
    </section></div>`);
  box.classList.add('interview');
  find('.conversation > .actions.wrap').after(find('.dialog-content > [role=alert]'));
  wireSettings();
  const answer=find('#interview-answer');
  const picks=find('.chat-library');
  if(picks)picks.onchange=()=>{
    c.picks=[...picks.querySelectorAll(':checked')].map(el=>el.value);
    syncContext();
  };
  answer.oninput=()=>{c.answer=answer.value;syncContext();};
  answer.onkeydown=e=>{if(e.key==='Enter'&&(e.ctrlKey||e.metaKey)&&!e.isComposing)find('[data-service=respond]').click();};
  syncContext();proof();
  const recent=find('.recent-turns');
  if(recent)requestAnimationFrame(()=>{recent.scrollTop=recent.scrollHeight;});
  (ready()?answer:find('#ai-key')).focus({preventScroll:true});
}
function chatPayload(){
  const c=chat;
  return {resume:material(c.draft),direction:c.draft.profile.target||'尚未确定',
    library:library().filter(item=>c.picks.includes(item.id)).map(item=>({title:item.title||types[item.type],text:organize(item)})),
    conversation:c.turns.map(({question,answer})=>({question,answer})),question:c.question,answer:c.answer.trim()};
}
function syncContext(){
  saveChat(chat);
  const data=chatPayload();
  const lines=['求职方向　'+data.direction];
  for(const [section,value] of Object.entries(data.resume)){
    if(section==='education'){
      for(const [key,text] of Object.entries(value))lines.push(fields[key]+'　'+text);
    }else if(Array.isArray(value)){
      for(const {index,...item} of value)lines.push(sections[section]+'　'+Object.values(item).join(' · '));
    }else lines.push((sections[section]||'实习经历')+'　'+value);
  }
  for(const item of data.library)lines.push(item.title+'　'+item.text);
  for(const turn of data.conversation)lines.push(turn.question,turn.answer);
  lines.push(data.question,data.answer);
  find('.context pre').textContent=lines.filter(Boolean).join('\n\n');
  find('[data-service=respond]').textContent=data.library.length?'发送回答与资料（'+data.library.length+'）':'发送回答';
}
async function chatTurn(action,btn){
  const c=chat;
  const payload=chatPayload();
  const skip=action==='skip-chat';
  if(skip&&(payload.answer||payload.library.length))return error('已有回答或选中资料，请先发送或清空。');
  if(action==='respond'&&!payload.answer&&!payload.library.length)return error('写一句回答，或者选择旁边的按钮让 AI 继续提问。');
  secret=find('#ai-key').value.trim();model=find('#ai-model').value.trim();
  if(!ready()||!model){
    find('.credentials').open=true;
    if(!model)find('.advanced-model').open=true;
    find(!model?'#ai-model':'#ai-key').focus();
    find('.key-error').textContent='请先填写模型和 API Key。';return;
  }
  payload.instruction=skip?(c.turns.length?'跳过本题，换一个角度提问':c.source?'检查已有稿件，先问最重要的问题':'没有思路，请先问一个可以轻松回答的问题，不要虚构经历'):
    action==='finish-chat'?'整理已有材料并进行投递前检查，指出还缺什么':'根据本轮回答更新简历并追问';
  const text=JSON.stringify(payload);
  if(text.length>24000)return error('对话过长。请先采用当前初稿，再从编辑器继续。');
  controller=new AbortController();
  const signal=controller.signal;
  const label=btn.textContent;
  btn.textContent='正在整理…';error('');
  find('.conversation').setAttribute('aria-busy','true');
  find('.chat-storage').textContent='正在整理回答，请稍候。';
  const enabled=box.querySelectorAll('textarea:enabled,select:enabled,input:enabled,button:enabled:not([data-service=dismiss])');
  enabled.forEach(el=>el.disabled=true);
  try{
    const reply=await request('ai',{task:'interview',provider,model,...access(),text},signal);
    if(signal.aborted||!box.open||c!==chat)return;
    const actionLabel=skip?(c.turns.length?'换个问题':c.source?'帮我检查':'不知道怎么写'):'整理并检查';
    addReply(c,payload.answer||(payload.library.length?'选取了已有经历':actionLabel),reply.text);
    paintChat();
  }catch(e){
    if(signal.aborted)return;
    find('.conversation').removeAttribute('aria-busy');
    find('.chat-storage').textContent='回答已保留，可以重试。';
    enabled.forEach(el=>el.disabled=false);
    btn.textContent=label;
    error(e.message);
  }
}
window.addEventListener('resize',()=>{if(box.open&&box.classList.contains('interview'))proof();});
window.addEventListener('hashchange',()=>{if(box.open)box.close();});
box.onclose=()=>{
  // A queued close event can arrive after another tool has opened.
  if(box.open)return;
  controller?.abort();target=null;box.replaceChildren();
  refreshHint(document);
};
box.onclick=async e=>{
  const btn=e.target.closest('[data-service]');
  if(!btn)return;
  const action=btn.dataset.service;
  if(action==='switch-chat'){
    const grid=find('.interview-grid');
    grid.dataset.view=btn.dataset.view;
    box.querySelectorAll('[data-service=switch-chat]').forEach(el=>el.setAttribute('aria-pressed',String(el===btn)));
    if(btn.dataset.view==='proof')proof();
    box.scrollTop=0;
    return;
  }
  if(action==='clear-chat'){
    btn.parentElement.innerHTML=control('确认清除对话和未采用的修改','discard-chat','delete-confirm')+control('取消','keep-chat','outline');
    return;
  }
  if(action==='keep-chat')return paintChat();
  if(action==='discard-chat'){
    const source=chat.source;
    discardInterview(source);
    return interview(source);
  }
  if(action==='chat-tools')return assistant(context(),'check');
  if(action==='manual-start'){
    box.close();document.querySelector('[data-action=start]')?.click();return;
  }
  if(action==='proof-fit'){
    chat.fit=!chat.fit;
    btn.textContent=chat.fit?'适合宽度':'查看整页';
    proof();
    return;
  }
  if(['respond','skip-chat','finish-chat'].includes(action))return chatTurn(action,btn);
  if(action==='rewind'){
    Object.assign(chat,chat.turns.pop().before);
    return paintChat();
  }
  if(action==='direction'||action==='suggest-layout'){
    chat.draft=copy(chat.draft);
    if(action==='direction')chat.draft.profile.target=btn.dataset.value;
    else {chat.draft.template=chat.layout.id;chat.draft.style={...chat.layout};}
    chat.changed=true;
    return paintChat();
  }
  if(action==='accept-chat'){
    if(chat.answer.trim()||chatPayload().library.length){
      find('.chat-switch [data-view=chat]').click();
      return error('还有未发送的回答或资料，请先发送或清空。');
    }
    const c=chat;
    discardInterview(c.source);
    chat=null;box.close();
    acceptDraft(c.draft,c.source);
    return;
  }
  if(action==='apply-settings'){
    const name=find('#ai-model').value.trim();
    if(!name)return error('请填写模型名称。');
    model=name;
    secret=managed()?'':find('#ai-key').value.trim();
    box.close();
    return;
  }
  if(action==='dismiss')box.close();
  if(['register','login','delete'].includes(action))account(action);
  if(['logout','import'].includes(action))auth(action);
  if(action==='save-key')return storeKey(false);
  if(action==='remove-key'){
    find('.key-actions').innerHTML=control('确认移除 '+provider+' 密钥','confirm-key','delete-confirm')+control('取消','keep-key','outline');
    return;
  }
  if(action==='confirm-key')return storeKey(true);
  if(action==='keep-key')return keyOptions();
  if(action==='forget'){secret='';find('#ai-key').value='';keyOptions();find('#ai-key').focus();}
  if(action==='remember'){
    secret=find('#ai-key').value.trim();model=find('#ai-model').value.trim();
    if(!ready()||!model)return error('请填写模型和 API Key。');
    keyOptions();
    error('');if(!find('.preferences'))find('details').open=false;
    find('#interview-answer')?.focus();
  }
  if(action==='generate')generate(btn);
  if(action==='copy'){
    try{await navigator.clipboard.writeText(find('#ai-output').value);btn.textContent='已复制';}
    catch{find('#ai-output').select();error('请手动复制选中的文字。');}
  }
  if(action==='apply'&&target?.isConnected){
    const text=find('#ai-output').value.trim();
    if(!text||text.length>target.maxLength)return error('内容为空或超出字段长度，请修改。');
    const field=target;
    box.close();field.focus();field.value=text;field.dispatchEvent(new InputEvent('input',{bubbles:true,inputType:'insertReplacementText'}));
  }
};
let selected=()=>null;
function context(){
  const draft=selected();
  if(draft)return [draft.profile.target,...contentBlocks(draft).map(b=>
    [b.heading,b.title,b.role,b.date,b.text].filter(Boolean).join(' · '))].filter(Boolean).join('\n');
  const root=document.querySelector('#app');
  return [...root.querySelectorAll('.wizard input:not([type=radio]),.wizard textarea,.editing textarea,.editing input[data-bind="ep:target"],.editing input[data-bind="ep:major"]')]
    .filter(el=>!/(name|phone|contact|links|city|school)$/.test(el.dataset.bind||'')).map(el=>el.value).filter(Boolean).join('\n');
}
document.addEventListener('click',e=>{
  const btn=e.target.closest('[data-tool]');
  if(!btn)return;
  if(btn.dataset.tool==='account')return account('login');
  if(btn.dataset.tool==='interview')return interview(document.querySelector('.workspace-editor')?selected():null);
  const field=btn.dataset.tool==='field'?btn.closest('label').querySelector('textarea'):null;
  const summary=field?.dataset.bind==='draft:summary';
  const task=summary?'summary':field?'polish':btn.dataset.tool==='check'?'check':document.querySelector('.wizard [data-bind="p:name"]')?'direction':document.querySelector('.wizard,.library')?'explore':document.querySelector('.workspace-editor')?'check':document.querySelector('.template-grid')?'layout':'direction';
  assistant(field&&!summary?field.value:context(),task,field);
});
function refreshHint(container){
  const hint=container.querySelector('.creation [data-tool=interview] small');
  if(hint)hint.textContent=ready()?'用 '+provider+' 对话起草，边聊边预览':'边聊边生成初稿，需自备 API Key';
}
export function decorate(container,getDraft,getLibrary){
  if(getLibrary)library=getLibrary;
  if(getDraft)selected=getDraft;
  const accountBtn=container.querySelector('[data-tool=account]');
  if(accountBtn)accountBtn.innerHTML=icon('profile',16)+(session.id?'我的账号':'登录');
  refreshHint(container);
  for(const field of container.querySelectorAll('textarea[data-bind]')){
    if(!/^(l:raw|w:.*:raw|review:.*|entry:.*:text|row:.*:text|draft:summary|draft:internship)$/.test(field.dataset.bind))continue;
    const label=field.closest('label')?.querySelector('span');
    if(label&&!label.querySelector('button'))label.insertAdjacentHTML('beforeend','<button type="button" class="ai-inline" data-tool="field">'+(field.dataset.bind==='draft:summary'?'起草简介':'润色文字')+'</button>');
  }
  container.querySelector('#download-preview')?.insertAdjacentHTML('beforebegin','<button type="button" class="button text" data-tool="check">AI 投递检查</button>');
}
