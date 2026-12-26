import * as model from './model.js';
import * as view from './views.js';
import {icon,esc,button,input,downloadBlob} from './ui.js';
import {paginate,showPages,imageData,hasPreviewContent} from './preview.js';

const root=document.querySelector('#app');
const dialog=document.querySelector('#dialog');
const notice=document.querySelector('#notice');
const storageKey='resume-workshop-v1';
const session=window.__RESUME_SESSION__||await apiJson('/api/auth/session');
const loaded=await apiJson('/api/workspace');
let revision=loaded.revision;
let saveError='';
const rawWorkspace=JSON.stringify(loaded.data);
let data=model.normalizeWorkspace(loaded.data);
const workspaceNormalized=JSON.stringify(data)!==rawWorkspace;
let saveConflict=false;
let saveState='saved';
let pendingSaves=0;
let saveTimer=null,saveAgain=false,saveInFlight=null;
let modelSettings={provider:'deepseek',baseUrl:'https://api.deepseek.com',model:'deepseek-chat',configured:false,hasKey:false,keyLast4:'',ready:false};
let importJobs=[];
let activeImportJob=null,pendingImportFiles=[],importPoll=null,settingsReturnJob='',pendingBackup=null;
const undo=new Map();
const redo=new Map();
const filter={query:'',archived:false,sort:'recent'};
const libraryFilter={type:'',query:''};
const importFilter={query:'',status:''};
let templateSource='', comparison;
const selectedDraft=()=>page==='templates'?data.drafts.find(r=>r.id===templateSource && !r.archived):undefined;
let previewPosition=0, fitSheet=false;
let compactPane='edit';
let lastEdit='';
let page='home', activeId='', panel='profile', zoom=1, downloadZoom=1;
let libraryDraft, pendingTemplate, reference, referenceURL, downloadState, dragging;
let noticeTimer, frame, previewTimer, modalFocus, dialogEpoch=0, importPollFailures=0;
let exporting=false,exportKind='';
const current=()=>data.drafts.find(r=>r.id===activeId);
const allTemplates=()=>[...model.templates,...data.custom];
const w=()=>data.wizard;

async function apiJson(url,options={}) {
  const headers={...(options.body?{'Content-Type':'application/json'}:{}),...(options.headers||{})};
  let response;
  try {response=await fetch(url,{...options,headers});}
  catch {throw Object.assign(Error('无法连接本地服务。'),{status:0,userMessage:'无法连接本地服务，请确认服务正在运行。'});}
  let payload=null;
  try {payload=await response.json();} catch {}
  if(response.status===401){location.reload();throw Object.assign(Error('登录状态已失效。'),{status:401,payload,userMessage:'登录状态已失效，请重新登录。'});}
  if (!response.ok) throw Object.assign(Error(payload?.error||`本地服务请求失败（${response.status}）。`),{status:response.status,payload,userMessage:payload?.error||'本地服务请求失败，请稍后重试。'});
  return payload;
}
async function refreshModelSettings() {
  try {modelSettings=await apiJson('/api/settings/model');}
  catch {modelSettings={...modelSettings,ready:false};}
}
async function refreshImportJobs() {
  try {importJobs=(await apiJson('/api/imports?limit=500')).jobs||[];}
  catch {importJobs=[];}
}
await Promise.all([refreshModelSettings(),refreshImportJobs()]);

function notify(message, error=false, forceGlobal=false) {
  clearTimeout(noticeTimer);
  if (dialog.open && error && !forceGlobal) {
    dialog.querySelector('.dialog-feedback')?.remove();
    const feedback=document.createElement('p');
    feedback.className='dialog-feedback warning';
    feedback.setAttribute('role','alert');
    feedback.textContent=message;
    dialog.querySelector('.dialog-head').after(feedback);
    return;
  }
  notice.hidden=false;
  notice.className=error?'notice-error':'';
  notice.textContent=message;
  noticeTimer=setTimeout(()=>notice.hidden=true,error?7000:3500);
}
function safeErrorLocation(error) {
  for(const line of String(error?.stack||'').split('\n')){
    const match=line.match(/(?:^|\/)(src|server)\/([\w./-]+\.m?js):(\d+)(?::\d+)?/);
    if(match)return `${match[1]}/${match[2]}:${match[3]}`;
  }
  return '';
}
function reportActionError(key,error) {
  console.error('Action failed:',key,'page='+page,error?.name||'Error',safeErrorLocation(error));
  notify(error?.userMessage||'操作失败，请重试。',true);
}
function reportUnexpectedError(error,context='runtime') {
  console.error('Runtime failed:',context,'page='+page,error?.name||'Error',safeErrorLocation(error));
  if(page==='editor'){saveState='error';renderSaveStatus();}
  notify(error?.userMessage||'操作失败，请重试。',true);
}
function validateActions(container) {
  for(const control of container.querySelectorAll('[data-action]')){
    const key=control.dataset.action;
    if(Object.hasOwn(actions,key)&&typeof actions[key]==='function')continue;
    console.error('Unknown action:',key);
    control.setAttribute('aria-disabled','true');
  }
}
function setSaveStatus(text,error=false) {
  const status=document.querySelector('#save-status');
  if(!status)return;
  status.textContent=text;
  status.classList.toggle('save-error',error);
}
function renderSaveStatus() {
  const labels={saved:'已保存',saving:'正在保存…',error:'保存失败',conflict:'保存冲突'};
  setSaveStatus(labels[saveState]||'已保存',saveState==='error'||saveState==='conflict');
}
function showSaveError(message,{canReload=false}={}) {
  saveError=message;
  let banner=document.querySelector('#storage-error');
  if(!message){banner?.remove();return;}
  if(!banner){
    banner=document.createElement('div');
    banner.id='storage-error';
    banner.className='warning';
    banner.setAttribute('role','alert');
    document.body.prepend(banner);
  }
  banner.innerHTML=esc(message)+button('下载当前资料备份','backup',{kind:'outline'})+
    (canReload?button('重新载入最新资料','reload-latest',{kind:'outline'}):button('重试保存','retry-save',{kind:'outline'}));
  if(dialog.open)notify(message,true);
  setSaveStatus(canReload?'保存冲突':'保存失败',true);
}
const conflict='另一窗口或页面已更新资料，保存已暂停。请先下载本页修改的备份，再重新载入最新资料。';
function save() {
  if(saveConflict)return;
  pendingSaves+=1;
  saveState='saving';
  renderSaveStatus();
  clearTimeout(saveTimer);
  saveTimer=setTimeout(()=>{saveTimer=null;flushSave();},160);
}
function flushSave() {
  if(saveConflict)return Promise.resolve(false);
  if(saveInFlight){saveAgain=true;return saveInFlight;}
  saveInFlight=(async()=>{
    saveState='saving';
    renderSaveStatus();
    do {
      saveAgain=false;
      const targetVersion=pendingSaves;
      const snapshot=model.copy(data);
      try {
        const result=await apiJson('/api/workspace',{method:'PUT',body:JSON.stringify({data:snapshot,revision})});
        revision=result.revision;
        saveState=pendingSaves===targetVersion&&!saveAgain?'saved':'saving';
        if(saveError)showSaveError('');
        renderSaveStatus();
      } catch (error) {
        if(error.status===409){
          saveConflict=true;
          saveState='conflict';
          showSaveError(conflict,{canReload:true});
          return false;
        }
        saveState='error';
        showSaveError('无法保存到本地服务。当前修改仍保留在这个页面，请确认本地服务运行后重试。');
        return false;
      }
    } while(saveAgain);
    return saveState==='saved';
  })().finally(()=>{saveInFlight=null;});
  return saveInFlight;
}
async function saveNow() {
  if(saveConflict)return false;
  save();
  clearTimeout(saveTimer);
  saveTimer=null;
  return flushSave();
}
window.addEventListener('beforeunload',event=>{
  if(saveError||saveState==='saving'||saveTimer||saveInFlight){event.preventDefault();event.returnValue=true;}
});
function navigate(to) {
  if (location.hash==='#'+to) route();
  else location.hash=to;
}
function route() {
  notice.hidden=true;
  closeDialog();
  const oldPage=page;
  const oldTab=root.querySelector('.sidebar [aria-current]');
  const oldLeft=oldTab?.getBoundingClientRect().left;
  const fromNavigation=document.activeElement.closest('.sidebar nav a');
  const [next,id,requestedPanel,requestedFocus]=location.hash.slice(1).split('/');
  const editorPanel=Object.hasOwn(view.panels,requestedPanel||'')?requestedPanel:'';
  const previous=activeId;
  page=Object.hasOwn(view.tabs,next)?next:'home';
  if (next==='wizard' && w()) page='wizard';
  if (next==='editor' && data.drafts.some(r=>r.id===id)) {
    page='editor'; activeId=id;
    if (previous!==id) {
      previewPosition=0;panel=editorPanel||'profile'; fitSheet=false;zoom=1;compactPane='edit';
    } else if (editorPanel) {
      panel=editorPanel;compactPane='edit';
    }
  }
  if(page==='templates')templateSource=oldPage==='editor'?activeId:'';
  window.scrollTo(0,0);
  render();
  const main=root.querySelector('main');
  const tab=root.querySelector('.sidebar [aria-current]');
  const focusRequested=page==='editor'&&editorPanel&&requestedFocus;
  if(!oldTab){
    root.querySelector('.app-shell').classList.add('first-visit');
    if(focusRequested)focusEditorTarget(editorPanel,requestedFocus);
    return;
  }
  if(fromNavigation)tab.focus({preventScroll:true});
  else {
    main.tabIndex=-1;
    main.focus({preventScroll:true});
  }
  if(focusRequested)focusEditorTarget(editorPanel,requestedFocus);
  const delta=oldLeft-tab.getBoundingClientRect().left;
  if(oldTab.hash!==tab.hash){
    tab.style.setProperty('--tab-distance',delta+'px');
    tab.classList.add('tab-arrival');
  }
  if(oldPage!==page || previous!==activeId){
    main.style.setProperty('--entry-x',delta?(-Math.sign(delta)*14)+'px':'0px');
    main.style.setProperty('--entry-y',delta?'0px':'10px');
    main.classList.add('page-arrival');
  }
}
function reveal(element){
  if(!element || matchMedia('(prefers-reduced-motion: reduce)').matches)return;
  element.getAnimations().filter(animation=>animation.id==='reveal').forEach(animation=>animation.cancel());
  element.animate([{opacity:.55,translate:'0 6px'},{opacity:1,translate:'0 0'}],
    {id:'reveal',duration:210,easing:'cubic-bezier(.2,.75,.25,1)'});
}
function render(openShape='') {
  sheetObserver.disconnect();
  lastEdit='';
  const previousScroll=root.querySelector('.editing')?.scrollTop || 0;
  const previousPanel=root.querySelector('.module-nav [aria-current=true]')?.dataset.id;
  const oldPreview=root.querySelector('#editor-preview');
  if(oldPreview?.clientWidth && oldPreview.dataset.owner===activeId)previewPosition=oldPreview.scrollTop;
  const expanded=[...root.querySelectorAll('.shape-detail[open]')].map(el=>el.id);
  const pages={
    home:()=>view.home(data,importJobs,modelSettings),
    resumes:()=>view.resumeList(data,filter),
    library:()=>view.libraryView(data.library,data.drafts,libraryFilter,importJobs,importFilter),
    templates:()=>view.templateCenter(allTemplates(),data.drafts,templateSource),
    wizard:()=>view.wizardView(w(),data.library.length>0),
    editor:()=>view.editorView(current(),panel,undo.get(activeId)?.length,allTemplates(),redo.get(activeId)?.length)
  };
  root.innerHTML=view.shell(page,pages[page](),session);
  if(page==='templates'){
    paintTemplates();
  }
  if(page==='wizard')updateReviewCount();
  const workbenchPaper=root.querySelector('.workbench-paper');
  if(workbenchPaper){
    const resume=data.drafts.find(item=>item.id===workbenchPaper.dataset.id);
    const sheet=workbenchPaper.querySelector('.workbench-sheet');
    if(resume && sheet){
      const first=paginate(resume).pages.firstElementChild;
      sheet.append(first);
      if(!first.querySelector('.resume-header,.resume-block,.resume-shape'))sheet.classList.add('sheet-blank');
    }
  }
  if(page==='editor') {
    setCompactPane(compactPane);
    root.querySelector('#editor-preview').dataset.owner=activeId;
    if(previousPanel===panel)root.querySelector('.editing').scrollTop=previousScroll;
    const nav=root.querySelector('.module-nav');
    const selected=nav.querySelector('[aria-current=true]');
    nav.scrollLeft=selected.offsetLeft-nav.offsetLeft-16;
    [...expanded,'shape-'+openShape].forEach(id=>{const el=document.getElementById(id);if(el)el.open=true;});
    refreshPreview();
  }
  renderSaveStatus();
  validateActions(root);
}
function markSelection(){
  const selected=document.activeElement.closest('.editing [data-entry]')?.dataset.entry;
  for(const block of root.querySelectorAll('#editor-preview [data-entry]')){
    block.classList.toggle('selected-entry',block.dataset.entry===selected);
  }
}
function setCompactPane(pane){
  const changed=compactPane!==pane;
  compactPane=pane;
  root.querySelector('.workspace-editor').dataset.pane=pane;
  root.querySelectorAll('.compact-jump button').forEach(button=>{
    button.setAttribute('aria-pressed',String(button.dataset.action==='jump-'+pane));
  });
  if(pane==='preview')refreshPreview();
  if(changed)reveal(root.querySelector(pane==='preview'?'.preview-panel':'.editing'));
}
function pageFit(viewport){
  const css=getComputedStyle(viewport);
  const width=Math.min(794,Math.max(160,viewport.clientWidth-parseFloat(css.paddingLeft)-parseFloat(css.paddingRight)-2));
  const height=viewport.clientHeight-parseFloat(css.paddingTop)-parseFloat(css.paddingBottom)-48;
  return Math.min(1,Math.max(120,height)*794/1122/width);
}
function refreshPreview(keepPage=false, jumpTo=null) {
  cancelAnimationFrame(frame);
  clearTimeout(previewTimer);
  const paint=()=>{
    cancelAnimationFrame(frame);
    clearTimeout(previewTimer);
    const container=document.querySelector('#editor-preview');
    if (!container || page!=='editor' || !container.clientWidth) return;
    const result=paginate(current());
    document.querySelector('#preview-warnings').innerHTML=result.warnings.length?`<p class="warning">${result.warnings.map(esc).join(' ')}</p>`:'';
    const overview=fitSheet && matchMedia('(min-width:901px)').matches;
    if(overview)zoom=pageFit(container);
    else if(fitSheet){fitSheet=false;zoom=1;}
    const toggle=root.querySelector('[data-action=fit-sheet]');
    toggle.textContent=overview?'适宽':'整页';
    toggle.setAttribute('aria-pressed',String(overview));
    const top=container.childElementCount?container.scrollTop:previewPosition;
    if(keepPage && container.childElementCount){
      redrawAtReadingPosition(container,result,zoom);
    }else{
      showPages(container,result,zoom);
      container.scrollTop=top;
    }
    const target=jumpTo===null?null:container.children[jumpTo];
    if(target)container.scrollTop+=target.getBoundingClientRect().top-container.getBoundingClientRect().top-12;
    markSelection();
    if(!container.querySelector('.resume-header,.resume-block,.resume-shape')){
      container.querySelector('.paper-frame')?.insertAdjacentHTML('afterbegin',`
        <div class="empty-preview">
          ${icon('logo',32)}<strong>从一条信息开始</strong>
          <p>填写后，这里会显示简历的实际排版。</p>
          <div class="actions wrap">${button('填写姓名','fix',{id:'name',kind:'outline'})}
          ${button('添加校园经历','first-entry',{symbol:'plus',kind:'primary'})}</div>
        </div>`);
    }
    document.querySelector('#zoom-label').textContent=Math.round(zoom*100)+'%';
    const count=root.querySelector('#page-count');
    if(result.count===1)count.textContent='1 页';
    else {
      const options=Array.from({length:result.count},(_,i)=>`<option value="${i}">第 ${i+1} 页</option>`).join('');
      count.innerHTML=`<select id="preview-jump" aria-label="跳至预览页">${options}</select> / ${result.count}`;
      updatePageNumber(container);
    }
  };
  frame=requestAnimationFrame(paint);
  // A throttled browser can pause animation frames during a viewport switch.
  previewTimer=setTimeout(paint,120);
}
function updatePageNumber(container){
  const select=root.querySelector('#preview-jump');
  if(!select)return;
  const top=container.getBoundingClientRect().top+container.clientHeight*.4;
  const pages=[...container.children];
  const index=pages.findIndex(page=>page.getBoundingClientRect().bottom>top);
  select.value=String(index<0?pages.length-1:index);
}
root.addEventListener('scroll',event=>{
  if(event.target.id==='editor-preview')updatePageNumber(event.target);
},true);
root.addEventListener('change',event=>{
  if(event.target.id==='compact-module'){
    actions.panel(event.target.value);
    root.querySelector('#compact-module').focus({preventScroll:true});
    return;
  }
  if(event.target.id!=='preview-jump')return;
  const container=root.querySelector('#editor-preview');
  const target=container.children[Number(event.target.value)];
  if(target)container.scrollTop+=target.getBoundingClientRect().top-container.getBoundingClientRect().top-12;
});
function openDialog(title,content,wide=false) {
  notice.hidden=true;
  dialogEpoch+=1;
  const replacing=dialog.open;
  if (!dialog.open) modalFocus=document.activeElement;
  dialog.className=wide?'wide':'';
  dialog.innerHTML=`<div class="dialog-head"><h2 id="dialog-title">${title}</h2><button type="button" class="icon-button" aria-label="关闭" data-action="close">${icon('close')}</button></div><div class="dialog-content">${content}</div>`;
  validateActions(dialog);
  if (!dialog.open) dialog.showModal();
  dialog.scrollTop=0;
  if(replacing)reveal(dialog.querySelector('.dialog-content'));
  const field=dialog.querySelector('input:not([type=file]),textarea');
  (field || dialog.querySelector('.icon-button')).focus({preventScroll:true});
}
const dialogIs=epoch=>dialog.open&&dialogEpoch===epoch;
function closeDialog() {if (dialog.open) dialog.close();}
dialog.addEventListener('close',()=>{
  if(dialog.open)return;
  comparison=null;
  stopImportPoll();
  activeImportJob=null;
  pendingBackup=null;
  settingsReturnJob='';
});
dialog.addEventListener('close',()=>{if (!dialog.open && modalFocus?.isConnected) modalFocus.focus();});
function openResume(resume,panelKey='',focusKey='') {
  closeDialog();
  const suffix=(panelKey?'/'+panelKey:'')+(focusKey?'/'+focusKey:'');
  navigate('editor/'+resume.id+suffix);
}
function addResume(resume) {data.drafts.unshift(resume);save();openResume(resume);}
function applyTemplate(resume, template) {resume.template=template.id; resume.style={...template};}
function recordEdit(r) {
  const items=undo.get(r.id) || [];
  const snapshot=model.snapshot(r).content;
  const redoButton=root.querySelector('[data-action=redo]');
  if(redoButton)redoButton.disabled=true;
  redo.delete(r.id);
  items.push(snapshot);
  undo.set(r.id,items.slice(-35));
  if(r.lastMatch&&!r.lastMatch.stale)r.lastMatch.stale=true;
  const control=root.querySelector('[data-action=undo]');
  if(control)control.disabled=false;
}
function commitEdit(r) {r.updated=model.now();save();refreshPreview();}
function edit(change, openShape='') {
  const r=current();
  recordEdit(r); change(r); commitEdit(r); render(openShape);
}
function reorder(collection,index,direction) {
  const next=index+direction;
  if (index<0 || next<0 || next>=collection.length) return;
  [collection[index],collection[next]]=[collection[next],collection[index]];
}
function moveEditorRow(kind,id,direction){
  const selector='[data-action="'+kind+'-up"]';
  const positions=new Map([...root.querySelectorAll(selector)].map(control=>
    [control.dataset.id,control.closest('.module-row,.editor-group').getBoundingClientRect().top]));
  edit(resume=>{
    if(kind==='entry')reorder(resume.entries,resume.entries.findIndex(entry=>entry.id===id),direction);
    else reorder(resume.order,resume.order.indexOf(id),direction);
  });
  for(const control of root.querySelectorAll(selector)){
    const row=control.closest('.module-row,.editor-group');
    const offset=positions.get(control.dataset.id)-row.getBoundingClientRect().top;
    if(offset && !matchMedia('(prefers-reduced-motion: reduce)').matches){
      row.animate([{transform:'translateY('+offset+'px)'},{transform:'translateY(0)'}],
        {duration:230,easing:'cubic-bezier(.2,.8,.2,1)'});
    }
    if(control.dataset.id===id){
      const preferred=row.querySelector('[data-action="'+kind+(direction>0?'-down':'-up')+'"]:not(:disabled)');
      (preferred || row.querySelector('button:not(:disabled)'))?.focus({preventScroll:true});
    }
  }
}
function wizardStep(next) {
  notice.hidden=true;
  const previous=w().step;
  const forward=next>previous;
  w().step=next; save(); render(); window.scrollTo(0,0);
  const wizard=root.querySelector('.wizard');
  wizard.style.setProperty('--step-travel',(previous-next)*100+'%');
  wizard.classList.add(forward?'step-forward':'step-back');
  const heading=root.querySelector('.wizard h1');
  heading.tabIndex=-1;
  heading.focus({preventScroll:true});
}
function updateReviewCount(){
  const output=root.querySelector('.review-count');
  if(!output)return;
  const reviews=Object.values(w().review);
  const pending=reviews.filter(item=>item.choice==='pending').length;
  const accepted=reviews.filter(item=>item.choice==='accept').length;
  output.textContent=pending?'还有 '+pending+' 段待核对':'已核对 '+reviews.length+' 段，将采用 '+accepted+' 段';
  const next=root.querySelector('[data-action=wizard-next] span');
  next.textContent=!pending && !accepted?'仅用基本资料生成':'生成初稿';
}
function prepareReview() {
  try {
    const existing=w().review;
    w().review=Object.fromEntries(w().entries.filter(e=>e.raw.trim()).map(e=>{
      const baseline=model.organize(e);
      const previous=existing[e.id];
      if(previous?.baseline===baseline)return [e.id,previous];
      const review={baseline,text:baseline,choice:'pending'};
      if(previous && (previous.text!==previous.baseline || previous.alternative!==undefined)){
        review.text=previous.showingLatest?previous.alternative:previous.text;
        review.alternative=baseline;
        review.showingLatest=false;
      }
      return [e.id,review];
    }));
    wizardStep(3);
  } catch {notify('整理失败。原始经历已保留，可以重试或转为手动编辑。',true);}
}
function finishWizard(manual=false) {
  const entries=w().entries.filter(e=>e.raw.trim());
  const unresolved=!manual && entries.find(e=>{
    const review=w().review[e.id];
    return !review || review.choice==='pending' || (review.choice==='accept' && !review.text.trim());
  });
  if (unresolved) {
    notify('请为每段经历选择处理方式，并为采用的经历保留文字。',true);
    const key=w().review[unresolved.id]?.choice==='accept'?'review':'decision';
    const field=root.querySelector('[data-bind="'+key+':'+unresolved.id+'"]');
    if(field){field.setAttribute('aria-invalid','true');field.focus();}
    return;
  }
  const processed=[];
  if(!manual && entries.every(e=>w().review[e.id].choice==='skip') && !Object.values(w().profile).some(value=>value.trim())){
    notify('当前简历还没有内容。请采用一段经历，或返回填写基本资料。',true);
    root.querySelector('.review-choices input')?.focus();
    return;
  }
  for(const entry of entries){
    const review=w().step===3?w().review[entry.id]:null;
    if(review?.choice==='skip')continue;
    const text=review?.text.trim()?review.text:entry.raw;
    const item=model.resumeEntry(entry,text);
    if(review && (review.choice==='pending'||!review.text.trim()))item.confirmed=false;
    processed.push(item);
  }
  for (const entry of entries) {
    if (!data.library.some(item=>item.id===entry.id)) data.library.unshift({...entry,updated:model.now()});
  }
  const resume=model.draft(w().profile.target.trim()?w().profile.target.trim()+'版':'通用实习简历',w().profile,processed);
  data.wizard=null;
  addResume(resume);
}
function getFileData(file) {
  return new Promise((resolve,reject)=>{
    const reader=new FileReader();
    reader.onload=()=>resolve(reader.result); reader.onerror=reject; reader.readAsDataURL(file);
  });
}
async function readImage(file) {
  if (!file || !['image/png','image/jpeg','image/webp'].includes(file.type) || file.size>1_000_000) throw Error('请选择小于 1 MB 的 PNG、JPG 或 WebP 图片。');
  const src=await getFileData(file);
  if (!imageData(src)) throw Error('图片格式无法识别。');
  const img=new Image();
  img.src=src;
  try {await img.decode();} catch {throw Error('图片已损坏，请重新选择。');}
  if (img.naturalWidth*img.naturalHeight>20_000_000) throw Error('图片像素过高，请缩小后重试。');
  return src;
}
function files(label,id,accept) {return `<label class="field"><span>${label}</span><input id="${id}" type="file" accept="${accept}"></label>`;}
function showImport() {
  pendingTemplate=null; reference=null;
  if(referenceURL){URL.revokeObjectURL(referenceURL);referenceURL=null;}
  openDialog('上传模板或参考',`<p>可编辑模板使用 .json。PNG、JPG、WebP 或 PDF 可作为排版参考。参考文件中没有可导入的编辑模块。</p>
    ${files('选择模板或参考文件','template-file','.json,.pdf,.png,.jpg,.jpeg,.webp')}
    ${button('下载模板文件示例','example-template',{kind:'outline',symbol:'download'})}`);
}
function updateReference() {
  if (!reference) return;
  openDialog('排版参考',`<p>${esc(reference.name)}</p>${reference.type==='application/pdf'?
    `<iframe class="reference-pdf" title="PDF 排版参考" src="${referenceURL}"></iframe><a class="text-link" href="${referenceURL}" target="_blank" rel="noopener">在新标签页打开参考</a>`:
    `<img class="reference-image" alt="上传的版式参考" src="${referenceURL}">`}`,true);
}
const setSheetScale=sheet=>{
  const width=sheet.getBoundingClientRect().width;
  if(width>0)sheet.style.setProperty('--sheet-scale',String(width/794));
};
const sheetObserver=new ResizeObserver(entries=>{
  for(const entry of entries){
    if(entry.contentRect.width>0)setSheetScale(entry.target);
  }
});
function sampleResume(){
  return {
    id:'preview-sample',
    name:'示例简历',
    profile:{...model.emptyProfile(),name:'林知夏',school:'示例大学',major:'数字媒体设计',grade:'本科',target:'产品设计实习生',contact:'contact@example.com',links:'portfolio.example.com'},
    entries:[
      {id:'preview-entry-1',source:'',type:'personal',title:'校园二手交易小程序',text:'整理访谈记录，梳理闲置物品发布流程。设计商品详情页与交易页面，完成交互原型。',raw:'',organization:'',role:'',start:'',end:'',sourceFile:'',sourceQuote:'',confirmed:true},
      {id:'preview-entry-2',source:'',type:'club',title:'校设计协会 · 视觉设计组',text:'参与招新活动的视觉设计，整理报名流程，为社团制作招新海报、报名指南和现场指引。',raw:'',organization:'',role:'',start:'',end:'',sourceFile:'',sourceQuote:'',confirmed:true},
      {id:'preview-entry-3',source:'',type:'course',title:'课程项目 · 图书馆座位预约',text:'观察同学查找空位和签到的过程，绘制用户流程图。根据试用反馈调整楼层筛选与取消预约的入口。',raw:'',organization:'',role:'',start:'',end:'',sourceFile:'',sourceQuote:'',confirmed:true}
    ],
    template:'clean',style:{...model.templates[0]},order:[...model.sectionOrder],hidden:[],
    internships:[{id:'preview-internship-1',organization:'校园服务中心',role:'产品设计助理',start:'2025.03',end:'2025.09',text:'整理新生在报到期间的常见问题，按办理地点和截止时间重排入学清单。用 Figma 制作手机端原型，邀请同学试用，记录他们在哪一步需要帮助。',sourceFile:'',sourceQuote:''}],
    skills:['Figma','用户访谈','原型设计','信息架构'],
    awards:['校级优秀学生干部','英语六级'],customSections:[],
    summary:'关注校园公共服务与日常使用体验，习惯通过访谈和原型测试发现问题。希望在产品设计岗位参与从需求梳理到交互验证的过程。',
    shapes:[],history:[],updated:'2026-01-01T00:00:00.000Z'
  };
}
function layoutFor(source,template){
  const useSample=!hasPreviewContent(source);
  const {history,...content}=source??{};
  const resume=useSample?sampleResume():model.copy(content);
  applyTemplate(resume,template);
  return paginate(resume);
}
function paintTemplates(){
  const templates=allTemplates();
  const source=selectedDraft();
  sheetObserver.disconnect();
  root.querySelectorAll('.template-sheet').forEach(sheet=>{
    const card=sheet.closest('.template-card');
    const template=templates.find(item=>item.id===card?.dataset.id);
    const count=card?.querySelector('.sheet-count');
    try {
      if(!template)throw Error('TEMPLATE_NOT_FOUND');
      const layout=layoutFor(source,template);
      sheet.replaceChildren(layout.pages.firstElementChild);
      setSheetScale(sheet);
      if(count)count.textContent=layout.count+' 页';
      if(card){
        card.dataset.action='template-preview';
        card.removeAttribute('aria-label');
      }
      sheetObserver.observe(sheet);
    } catch(error) {
      if(card){
        card.dataset.action='template-retry';
        card.setAttribute('aria-label','模板预览生成失败，点击重试');
      }
      try {
        const message=document.createElement('span');
        message.className='template-error';
        message.textContent='预览生成失败，重试';
        sheet.replaceChildren(message);
      } catch {}
      if(count)count.textContent='预览失败';
      console.error('Template preview failed:',template?.id||card?.dataset.id||'',error?.name||'Error',safeErrorLocation(error));
    }
  });
}
function drawComparison(){
  const preview=dialog.querySelector('#template-preview');
  if(!preview || !dialog.open || !comparison)return;
  const {layout,expanded}=comparison;
  const desktop=matchMedia('(min-width:901px)').matches;
  const width=Math.min(794,Math.max(160,preview.clientWidth-26));
  const fit=desktop?pageFit(preview):1;
  const scale=expanded?Math.max(1.18,794/width):fit;
  redrawAtReadingPosition(preview,layout,scale);
  dialog.querySelector('#compare-count').textContent=layout.count+' 页';
  const warning=dialog.querySelector('#compare-warning');
  warning.hidden=!layout.warnings.length;
  warning.textContent=layout.warnings.join(' ');
  const toggle=dialog.querySelector('[data-action=template-zoom]');
  toggle.textContent=expanded?(desktop?'查看整页':'适应宽度'):'放大';
  toggle.setAttribute('aria-pressed',String(expanded));
}
function showTemplate(template, imported=false) {
  pendingTemplate=template;
  const source=selectedDraft();
  const emptySource=Boolean(source&&!hasPreviewContent(source));
  comparison={source,emptySource,expanded:false,layout:layoutFor(source,template)};
  const title=source?'试排 · '+esc(source.name || '未命名简历'):imported?esc(template.name):'模板预览';
  const emptyNote=emptySource?'<p class="warning">当前稿为空，预览使用示例内容；应用后只会修改版式，不会写入示例姓名、经历或联系方式。</p>':'';
  openDialog(title,`${emptyNote}${view.templateToolbar(allTemplates(),template.id,imported)}
    <p id="compare-warning" class="warning" hidden></p>
    <div id="template-preview" class="preview-scroll dialog-preview" tabindex="0" aria-label="简历预览"></div>
    <div class="dialog-actions">${imported?button('添加到模板中心','confirm-import',{kind:'primary'}):''}
    ${source && !imported?button('应用到此稿','apply-template',{kind:'outline'})+button('另存为副本','copy-template',{kind:'primary',symbol:'copy'}):button('用此模板新建','new-template',{kind:imported?'outline':'primary'})}</div>`,true);
  drawComparison();
}
function showHistory() {
  const r=current();
  openDialog('版本记录',`<p>保存当前稿的内容、版式与图形。恢复旧稿时会自动保存恢复前的稿件。</p>
    ${input('修改备注（可选）','history-note','',{placeholder:'例如 根据老师建议补充个人分工',max:300})}
    ${button('保存当前版本','save-version',{kind:'primary',symbol:'plus'})}
    <div class="history-list"><h3>历史版本（${r.history.length}）</h3>
    ${r.history.length?r.history.map(v=>`<div class="record"><div class="grow"><time datetime="${esc(v.at)}">${model.dateLabel(v.at)}</time>
      <strong>${esc(v.note || v.content.name || '未命名简历')}</strong>
      <small>${esc(v.content.profile.target || '通用实习')} · ${esc(v.content.style.name)} · ${v.content.entries.length} 段校园经历</small></div>
      ${button('查看','view-version',{id:v.id,kind:'outline'})}</div>`).join(''):'<p class="muted">保存后，可在这里对照旧稿和恢复内容。</p>'}</div>`);
}
function showDownload(reset=true) {
  if (reset) {
    downloadZoom=1;
    const resume=model.copy(current());
    const layout=paginate(resume);
    const name=(resume.name.trim()||'未命名简历').replace(/[<>:"/\\|?*\x00-\x1f]/g,'_').replace(/[ .]+$/,'') || '简历';
    const contentBlocking=[
      ...(!resume.profile.name.trim()?['请填写姓名。']:[]),
      ...(!resume.profile.contact.trim()?['请填写联系方式。']:[]),
      ...(resume.entries.some(e=>!e.confirmed)?['请先核对未确认的经历。']:[])
    ];
    const layoutBlocking=layout.warnings.filter(msg=>!msg.includes('可能遮挡正文'));
    const blocking=[...contentBlocking,...layoutBlocking];
    downloadState={layout,resume,name:name+'.pdf',blocking,contentBlocking,pdfBlocking:blocking,wordBlocking:contentBlocking};
  }
  const {layout,resume,name,blocking,pdfBlocking,wordBlocking}=downloadState;
  const issues=[];
  const {profile,entries}=resume;
  if(!profile.name.trim())issues.push(['name','填写姓名']);
  if(!profile.contact.trim())issues.push(['contact','填写联系方式']);
  if(entries.some(e=>!e.confirmed))issues.push(['entries','核对经历']);
  if(layout.warnings.some(msg=>msg.includes('图形')))issues.push(['shapes','调整图形']);
  const warnings=[...blocking,...layout.warnings.filter(msg=>msg.includes('可能遮挡正文'))];
  openDialog('预览与下载',`<div class="section-head"><div><strong>${esc(name)}</strong><p>${layout.count} 页</p></div><div class="actions">${button('缩小','download-zoom-out',{kind:'text'})}<output id="download-scale">${Math.round(downloadZoom*100)}%</output>${button('放大','download-zoom-in',{kind:'text'})}</div></div>
    ${warnings.length?`<ul class="warning">${warnings.map(msg=>`<li>${esc(msg)}</li>`).join('')}</ul>`:''}
    <div class="actions wrap">${issues.map(([id,label])=>button(label,'fix',{id,kind:'outline'})).join('')}</div>
    <p class="field-hint">Word 导出保留文字、分段和标题，便于继续编辑；自由绘制的图形不会包含在 Word 中。PDF 仍按当前分页和版式导出。Word 只受姓名、联系方式和经历确认检查限制，不受分页或图形警告阻塞。</p>
    <div id="download-preview" class="preview-scroll dialog-preview"></div>
    <div class="dialog-actions">${button('返回编辑','close',{kind:'outline'})}${button('打印或另存 PDF','print',{kind:'outline',disabled:Boolean(pdfBlocking.length)})}${button('下载 Word','export-word',{kind:'outline',symbol:'download',disabled:Boolean(wordBlocking.length)})}${button('下载 PDF','export',{kind:'primary',symbol:'download'})}</div>`,true);
  updateExportControl();
  showPages(dialog.querySelector('#download-preview'),layout,downloadZoom*0.85);
}
function redrawAtReadingPosition(viewport,layout,scale){
  const top=viewport.getBoundingClientRect().top;
  const pages=[...viewport.children];
  const index=pages.findIndex(el=>el.getBoundingClientRect().bottom>top);
  if(index<0 || index>=layout.count){
    showPages(viewport,layout,scale);
    return;
  }
  const rect=pages[index].getBoundingClientRect();
  const offset=(top-rect.top)/rect.height;
  const horizontal=viewport.scrollLeft/Math.max(1,viewport.scrollWidth-viewport.clientWidth);
  showPages(viewport,layout,scale);
  const next=viewport.children[index].getBoundingClientRect();
  viewport.scrollTop+=next.top-top+offset*next.height;
  viewport.scrollLeft=horizontal*(viewport.scrollWidth-viewport.clientWidth);
}
function scaleDownload(delta){
  downloadZoom=Math.max(.55,Math.min(2,downloadZoom+delta));
  redrawAtReadingPosition(dialog.querySelector('#download-preview'),downloadState.layout,downloadZoom*.85);
  dialog.querySelector('#download-scale').value=Math.round(downloadZoom*100)+'%';
}
function updateExportControl(){
  for(const [action,label,kind,busy,blocking] of [
    ['export','下载 PDF','pdf','正在生成 PDF',downloadState.pdfBlocking||[]],
    ['export-word','下载 Word','word','正在生成 Word',downloadState.wordBlocking||[]]
  ]){
    const control=dialog.querySelector('[data-action="'+action+'"]');
    if(!control)continue;
    const active=exporting&&exportKind===kind;
    control.disabled=exporting||Boolean(blocking.length);
    control.setAttribute('aria-busy',String(active));
    control.querySelector('span').textContent=active?busy:label;
  }
}
function showExportResult(name) {
  if(dialog.open && dialog.querySelector('#download-preview')){
    dialog.querySelector('.dialog-feedback')?.remove();
    const feedback=document.createElement('p');
    feedback.className='dialog-feedback export-result';
    feedback.setAttribute('role','status');
    feedback.textContent='已生成 '+name;
    dialog.querySelector('.dialog-actions').before(feedback);
  }else if(!dialog.open)notify(name+' 已生成。');
}
async function exportPdf() {
  const state=downloadState;
  if (exporting || state.pdfBlocking.length) return;
  exporting=true;
  exportKind='pdf';
  updateExportControl();
  dialog.querySelector('.dialog-feedback')?.remove();
  let failed=false;
  try {
    const response=await fetch('/pdf',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({pages:state.layout.pages.outerHTML})});
    if (!response.ok) throw Error();
    downloadBlob(await response.blob(),state.name);
    showExportResult(state.name);
  } catch {failed=true;}
  finally {
    exporting=false;
    exportKind='';
    updateExportControl();
    if(failed)notify('PDF 下载失败。可重试，或选择“打印或另存 PDF”。',true);
  }
}
async function exportWord() {
  const state=downloadState;
  if (exporting || state.wordBlocking.length) return;
  const resume=state.resume||current();
  if(!resume)return;
  exporting=true;
  exportKind='word';
  updateExportControl();
  dialog.querySelector('.dialog-feedback')?.remove();
  let failed=false;
  try {
    const response=await fetch('/api/export/docx',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({draft:resume})});
    if (!response.ok) throw Error();
    const name=state.name.replace(/\.pdf$/i,'.docx');
    downloadBlob(await response.blob(),name);
    showExportResult(name);
  } catch {failed=true;}
  finally {
    exporting=false;
    exportKind='';
    updateExportControl();
    if(failed)notify('Word 下载失败，请重试。',true);
  }
}
function printPdf() {
  const pages=downloadState.layout.pages.cloneNode(true);
  const title=document.title;
  pages.classList.add('browser-print');
  document.body.append(pages);
  document.title=downloadState.name.replace(/\.pdf$/,'');
  window.addEventListener('afterprint',()=>{pages.remove();document.title=title;},{once:true});
  window.print();
}
function showSettings() {
  openDialog('设置',view.settingsView(modelSettings,session,Boolean(settingsReturnJob)),true);
}
function showJobMatch(id='',draftText=null) {
  const available=data.drafts.filter(draft=>!draft.archived);
  let resume=id?available.find(draft=>draft.id===id):(page==='editor'?current():undefined);
  if(!resume)resume=[...available].sort((a,b)=>b.updated.localeCompare(a.updated))[0];
  if(!resume){notify('请先创建一份简历，再粘贴岗位描述进行匹配。',true);return;}
  const initialText=typeof draftText==='string'&&draftText.trim()?draftText:null;
  openDialog('JD 岗位匹配',view.jobMatchView(available,resume.id,initialText),true);
}
function analyzeJobMatch() {
  const select=dialog.querySelector('#jd-source');
  const resume=data.drafts.find(draft=>draft.id===select?.value);
  const text=dialog.querySelector('#jd-text')?.value||'';
  if(!resume){notify('找不到要分析的简历。',true);return;}
  try {
    const match=model.analyzeJobDescription(text,resume);
    recordEdit(resume);
    resume.lastMatch=match;
    resume.updated=model.now();
    save();
    render();
    openDialog('JD 岗位匹配',view.jobMatchView(data.drafts.filter(draft=>!draft.archived),resume.id),true);
  } catch (error) {
    notify(error.message||'岗位描述分析失败。',true);
  }
}
function modelFormPayload() {
  return {
    provider:dialog.querySelector('#model-provider')?.value||'custom',
    baseUrl:dialog.querySelector('#model-base')?.value.trim()||'',
    model:dialog.querySelector('#model-name')?.value.trim()||'',
    apiKey:dialog.querySelector('#model-key')?.value.trim()||''
  };
}
function setModelFeedback(message,error=false) {
  const field=dialog.querySelector('#model-feedback');
  if(!field)return;
  field.textContent=message;
  field.className='field-feedback'+(error?' save-error':'');
}
function setSettingsBusy(busy) {
  for(const action of ['save-model-settings','test-model-settings','test-effective-model']){
    const control=dialog.querySelector('[data-action="'+action+'"]');
    if(!control)continue;
    control.disabled=busy;
    control.setAttribute('aria-busy',String(busy));
  }
}
async function saveModelForm({test=false}={}) {
  let activeEpoch=dialogEpoch;
  setSettingsBusy(true);
  try {
    const saved=await apiJson('/api/settings/model',{method:'PUT',body:JSON.stringify(modelFormPayload())});
    modelSettings=saved;
    await refreshModelSettings();
    render();
    if(!dialogIs(activeEpoch))return;
    showSettings();
    activeEpoch=dialogEpoch;
    setModelFeedback('模型设置已保存。');
    if(!test)return;
    setModelFeedback('设置已保存，正在测试连接…');
    setSettingsBusy(true);
    const result=await apiJson('/api/settings/model/test',{method:'POST'});
    if(!dialogIs(activeEpoch))return;
    setModelFeedback(result.message||'连接成功。');
  } catch (error) {
    if(dialogIs(activeEpoch))setModelFeedback(error.message||'操作失败，请重试。',true);
  } finally {
    if(dialogIs(activeEpoch))setSettingsBusy(false);
  }
}
function showImportFolder() {
  pendingImportFiles=[];
  activeImportJob=null;
  openDialog('导入文件夹',view.importFolderDialog(modelSettings),true);
  updateImportSelection();
}
function stopImportPoll() {
  if(importPoll){clearTimeout(importPoll);importPoll=null;}
}
function updateImportSelection() {
  const container=document.getElementById('import-selection');
  if(!container)return;
  const start=dialog.querySelector('[data-action="import-start"]');
  if(!pendingImportFiles.length){
    container.innerHTML='<p class="muted">尚未选择文件。支持文字型或扫描版 PDF、DOCX、TXT、Markdown、PNG/JPG/WebP；单个文件 8 MB 以内，一次最多 40 个文件。</p>';
    if(start)start.disabled=true;
    return;
  }
  const total=pendingImportFiles.reduce((sum,file)=>sum+file.size,0);
  const invalid=pendingImportFiles.length>40||total>32*1024*1024||pendingImportFiles.some(file=>file.size>8*1024*1024);
  container.innerHTML=`<div class="import-selection-head"><strong>已选择 ${pendingImportFiles.length} 个文件</strong><span>${(total/1024/1024).toFixed(1)} MB</span></div>
    ${invalid?'<p class="warning">文件数量或大小超过限制：最多 40 个文件、单个 8 MB、合计 32 MB。</p>':''}
    <ul class="selected-file-list">${pendingImportFiles.slice(0,8).map(file=>`<li>${esc(file.webkitRelativePath||file.name)}</li>`).join('')}${pendingImportFiles.length>8?`<li>以及另外 ${pendingImportFiles.length-8} 个文件</li>`:''}</ul>`;
  if(start)start.disabled=invalid;
}
function readFileAsBase64(file) {
  return new Promise((resolve,reject)=>{
    const reader=new FileReader();
    reader.onload=()=>resolve(String(reader.result||'').replace(/^data:[^;]+;base64,/,''));
    reader.onerror=()=>reject(Error(`无法读取文件 ${file.name}。`));
    reader.readAsDataURL(file);
  });
}
async function uploadImportFiles() {
  if(!pendingImportFiles.length){notify('请先选择文件夹或文件。',true);return;}
  if(pendingImportFiles.length>40){notify('一次最多导入 40 个文件。',true);return;}
  if(pendingImportFiles.some(file=>file.size>8*1024*1024)){notify('单个文件不能超过 8 MB。',true);return;}
  if(pendingImportFiles.reduce((sum,file)=>sum+file.size,0)>32*1024*1024){notify('本次文件总大小不能超过 32 MB。',true);return;}
  const epoch=dialogEpoch;
  const start=dialog.querySelector('[data-action="import-start"]');
  if(start){start.disabled=true;start.setAttribute('aria-busy','true');start.querySelector('span').textContent='正在上传…';}
  try {
    const files=await Promise.all(pendingImportFiles.map(async file=>({
      name:file.name,path:file.webkitRelativePath||file.name,type:file.type,data:await readFileAsBase64(file)
    })));
    const target=dialog.querySelector('#import-target')?.value.trim()||'';
    const result=await apiJson('/api/imports',{method:'POST',body:JSON.stringify({files,target})});
    pendingImportFiles=[];
    await refreshImportJobs();
    if(page==='home'||page==='library')render();
    if(dialogIs(epoch))showImportJob(result.job);
    else notify('导入已开始，可在“最近导入”中查看进度。');
  } catch (error) {
    if(dialogIs(epoch)){
      if(start){start.disabled=false;start.removeAttribute('aria-busy');start.querySelector('span').textContent='开始导入';}
      notify(error.message||'上传失败，请重试。',true);
    } else notify(error.message||'上传失败，请重试。',true,true);
  }
}
function setImportBusy(busy) {
  for(const action of ['import-summarize','import-retry','import-reconnect']){
    const control=dialog.querySelector('[data-action="'+action+'"]');
    if(!control)continue;
    control.disabled=busy;
    control.setAttribute('aria-busy',String(busy));
  }
}
function showImportJob(job) {
  stopImportPoll();
  activeImportJob=job;
  openDialog('导入文件夹',view.importJobView(job,modelSettings),true);
  if(['queued','extracting','summarizing'].includes(job.status)) startImportPoll(job.id);
}
function scheduleImportPoll(jobId,delay=900) {
  const epoch=dialogEpoch;
  importPoll=setTimeout(async()=>{
    importPoll=null;
    if(!dialogIs(epoch)||activeImportJob?.id!==jobId)return;
    try {
      const {job}=await apiJson('/api/imports/'+jobId);
      if(!dialogIs(epoch)||activeImportJob?.id!==jobId)return;
      importPollFailures=0;
      activeImportJob=job;
      openDialog('导入文件夹',view.importJobView(job,modelSettings),true);
      if(['queued','extracting','summarizing'].includes(job.status)) startImportPoll(jobId);
      else {
        await refreshImportJobs();
        if(page==='home'||page==='library')render();
      }
    } catch (error) {
      if(!dialogIs(epoch)||activeImportJob?.id!==jobId)return;
      importPollFailures+=1;
      if(importPollFailures<=3){
        notify('暂时无法读取导入进度，正在重试…',true);
        scheduleImportPoll(jobId,Math.min(5000,900*2**importPollFailures));
      } else {
        notify('进度查询多次失败。任务仍会在本机继续执行，可点击“重新查询进度”。',true);
      }
    }
  },delay);
}
function startImportPoll(jobId) {
  stopImportPoll();
  importPollFailures=0;
  scheduleImportPoll(jobId,900);
}
function readImportReview() {
  const job=activeImportJob;
  if(!job?.result?.candidate)return null;
  const profile={...model.emptyProfile()};
  for(const key of Object.keys(profile)){
    const field=dialog.querySelector('[data-import-profile="'+key+'"]');
    if(field)profile[key]=field.value.trim();
  }
  const items=[];
  job.result.candidate.items.forEach((item,index)=>{
    const check=dialog.querySelector('[data-import-check="'+index+'"]');
    if(check && !check.checked)return;
    const value=key=>dialog.querySelector('[data-import-field="'+index+':'+key+'"]')?.value.trim()??'';
    const text=value('text');
    const title=value('title');
    if(!text&&!title)return;
    items.push({...item,title,text,organization:value('organization'),role:value('role'),start:value('start'),end:value('end')});
  });
  const lines=id=>String(dialog.querySelector(id)?.value||'').split(/\r?\n/).map(item=>item.trim()).filter(Boolean);
  return {profile,items,summary:dialog.querySelector('#import-summary')?.value.trim()||'',skills:lines('#import-skills'),awards:lines('#import-awards')};
}
function createImportDraft() {
  const job=activeImportJob;
  const review=readImportReview();
  if(!job||!review)return;
  if(!review.profile.target&&job.target)review.profile.target=job.target;
  if(!review.items.length&&!Object.values(review.profile).some(Boolean)){notify('请至少采用一条经历，或填写基本信息。',true);return;}
  const sourceIds=new Map();
  for(const [index,item] of review.items.entries()){
    if(item.kind==='internship')continue;
    const kind=['course','club','contest','personal'].includes(item.kind)?item.kind:'personal';
    const title=item.title||item.organization||'导入经历';
    const raw=item.evidence||item.text;
    if(!raw)continue;
    let libraryEntry=data.library.find(entry=>entry.title===title&&entry.raw===raw);
    if(!libraryEntry){
      libraryEntry=model.experience(kind);
      Object.assign(libraryEntry,{title,raw,role:item.role||'',sourceFile:item.file||'',updated:model.now()});
      data.library.unshift(libraryEntry);
    }
    sourceIds.set(index,libraryEntry.id);
  }
  const entries=[];
  const internships=[];
  for(const [index,item] of review.items.entries()){
    const kind=['course','club','contest','personal'].includes(item.kind)?item.kind:'personal';
    const title=item.title||item.organization||'导入经历';
    if(item.kind==='internship'){
      internships.push({
        id:model.uid(),organization:item.organization||item.title||'',role:item.role||'',
        start:item.start||'',end:item.end||'',text:item.text,sourceFile:item.file||'',sourceQuote:item.evidence||''
      });
      continue;
    }
    entries.push({
      id:model.uid(), source:sourceIds.get(index)||'', type:kind, title, text:item.text,
      raw:item.evidence||'', organization:item.organization||'', role:item.role||'',
      start:item.start||'', end:item.end||'', sourceFile:item.file||'', sourceQuote:item.evidence||'',
      confirmed:false
    });
  }
  const name=review.profile.target?review.profile.target+'版':'导入初稿';
  const resume=model.draft(name,review.profile,entries);
  resume.internships=internships;
  resume.skills=review.skills;
  resume.awards=review.awards;
  resume.summary=review.summary;
  resume.importSource=job.id;
  resume.updated=model.now();
  addResume(resume);
  notify('已生成导入草稿。请逐段核对后确认。');
}
function showDraftDelete(id) {
  const resume=data.drafts.find(item=>item.id===id);
  if(!resume)return;
  openDialog('删除简历',`<p>确定删除“${esc(resume.name.trim()||'未命名简历')}”吗？删除后不会出现在归档或最近记录中。</p>
    <p class="muted">删除只影响这份简历，不会删除资料库里的原始经历。</p>
    <div class="dialog-actions">${button('取消','close',{kind:'outline'})}${button('确认删除','draft-delete-confirm',{id,kind:'primary'})}</div>`);
}
function showLibraryDelete(id) {
  const item=data.library.find(entry=>entry.id===id);
  if(!item)return;
  const used=data.drafts.filter(resume=>resume.entries.some(entry=>entry.source===id)).length;
  openDialog('移除经历资料',`<p>确定从资料库移除“${esc(item.title||model.types[item.type])}”吗？</p>
    ${used?`<p class="muted">有 ${used} 份简历引用了这段资料，已写入简历的正文不会被删除，但之后无法再从资料库复用。</p>`:''}
    <div class="dialog-actions">${button('取消','close',{kind:'outline'})}${button('确认移除','library-remove-confirm',{id,kind:'primary'})}</div>`);
}
function offerLocalMigration() {
  if(data.drafts.length||data.library.length||data.custom.length||data.wizard)return;
  if(localStorage.getItem('resume-workshop-migration-dismissed')==='1')return;
  let old;
  try {
    const raw=localStorage.getItem(storageKey);
    if(!raw)return;
    old=JSON.parse(raw);
    if(!old||!Array.isArray(old.drafts)||!Array.isArray(old.library)||!Array.isArray(old.custom))return;
    if(!old.drafts.length&&!old.library.length&&!old.custom.length&&!old.wizard)return;
  } catch {return;}
  openDialog('导入本机旧草稿',`<p>发现旧版本保存在浏览器里的简历、经历资料或模板。可以导入到当前本地数据目录。</p>
    <p class="muted">导入不会删除旧数据；完成保存后，旧浏览器草稿会被清理。导入前不会覆盖当前空白工作区。</p>
    <div class="dialog-actions">${button('暂不导入','migrate-later',{kind:'outline'})}${button('导入本机草稿','migrate-local',{id:'1',kind:'primary'})}</div>`);
}
async function migrateLocalData(override=null) {
  let old=override;
  if(!old){
    try {old=JSON.parse(localStorage.getItem(storageKey)||'null');} catch {old=null;}
  }
  if(!old||!Array.isArray(old.drafts)||!Array.isArray(old.library)||!Array.isArray(old.custom)){notify('本机旧草稿格式无效。',true);return;}
  delete old.revision;
  data=model.normalizeWorkspace(old);
  saveError='';
  saveConflict=false;
  save();
  await flushSave();
  if(saveError){notify('导入失败，旧草稿仍保留在浏览器里。',true);return;}
  localStorage.removeItem(storageKey);
  localStorage.removeItem('resume-workshop-migration-dismissed');
  closeDialog();
  render();
  notify('已导入本机旧草稿。');
}

function showLibraryForm(item) {
  libraryDraft=model.copy(item);
  const linked=data.drafts.filter(r=>r.entries.some(e=>e.source===item.id));
  openDialog(item.raw?'编辑经历资料':'添加经历',`${view.experienceFields(libraryDraft,'l:',true)}${linked.length?`<p>已用于 ${esc(linked.map(r=>r.name).join('、'))}。可选择要更新的稿件。</p>
    ${linked.map(r=>`<label class="module-row"><span>${esc(r.name)}</span><input type="checkbox" value="${r.id}" name="update-resume"></label>`).join('')}`:''}
    <div class="dialog-actions">${button('保存资料','library-save',{kind:'primary'})}</div>`);
}
function newShape(type, src) {
  const s={id:model.uid(),type,page:1,x:54,y:990,w:type==='line'?220:150,h:type==='line'?2:60,text:'',src};
  edit(r=>r.shapes.push(s),s.id);
}

function changeHistory(source,destination){
  const trigger=document.activeElement.dataset.action;
  const r=current();
  const next=source.get(r.id)?.pop();
  if(!next)return;
  const stack=destination.get(r.id) || [];
  stack.push(model.snapshot(r).content);
  destination.set(r.id,stack);
  const {archived}=r;
  Object.assign(r,next,{archived});
  commitEdit(r);
  render();
  if(trigger==='undo'||trigger==='redo'){
    const opposite=trigger==='undo'?'redo':'undo';
    const target=root.querySelector('[data-action="'+trigger+'"]:enabled') ||
      root.querySelector('[data-action="'+opposite+'"]');
    target.focus({preventScroll:true});
  }
}

function archiveDraft(id,archived){
  const r=data.drafts.find(draft=>draft.id===id);
  r.archived=archived;
  if(archived && activeId===id)activeId='';
  save();
  render();
  if(!saveError)notify(archived?'已移至归档，可在“已归档”中恢复。':'已恢复到全部简历。');
}

function focusLast(selector){
  const items=root.querySelectorAll(selector);
  const last=items[items.length-1];
  last?.focus({preventScroll:true});
  if(last)reveal(last.closest('.compact-edit-row'));
}
function focusEditorTarget(panelKey,focusKey){
  if(!focusKey)return;
  const value=String(focusKey);
  const safe=window.CSS?.escape?CSS.escape(value):value.replace(/["\\]/g,'\\$&');
  const selector=panelKey==='profile'
    ?`.editing [data-bind="p:${safe}"]`
    :panelKey==='entries'
      ?`.editing [data-entry="${safe}"] input,.editing [data-entry="${safe}"] textarea`
      :'.editing input,.editing textarea,.editing button';
  const field=root.querySelector(selector) || root.querySelector('.editing input,.editing textarea,.editing button');
  field?.focus({preventScroll:true});
  field?.scrollIntoView({block:'nearest',behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});
}
function focusPanel(key,selector){
  compactPane='edit';
  panel=key;
  render();
  const field=root.querySelector(selector) || root.querySelector('.editing input,.editing textarea,.editing button');
  field?.focus({preventScroll:true});
  field?.scrollIntoView({block:'nearest',behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});
}

function startWizard(type){
  data.wizard ||= {
    step:type?1:0,profile:model.emptyProfile(),
    entries:[model.experience(type)],review:{},prompts:{}
  };
  save();
  navigate('wizard');
}
function selectSample(id){
  const note=root.querySelector('.source-note');
  const pages=[...root.querySelectorAll('.deck-page')];
  const active=pages.findIndex(el=>el.dataset.id===(id || note.dataset.id));
  if(active<0)return;
  note.hidden=Boolean(id);
  note.classList.toggle('sample-stage',!id);
  note.dataset.id=pages[active].dataset.id;
  pages.forEach((el,index)=>{
    const center=index===active;
    el.dataset.slot=['center','left','right'][(index-active+pages.length)%pages.length];
    el.hidden=center && !id;
    el.classList.toggle('sample-stage',center && Boolean(id));
    el.dataset.action=center?'template-preview':'sample-layout';
    el.setAttribute('aria-label',(center?'放大':'切换到')+model.templates[index].name);
  });
  root.querySelectorAll('.sample-controls button').forEach(el=>
    el.setAttribute('aria-pressed',String((el.dataset.id || null)===id)));
  if(document.activeElement===document.body)root.querySelector('.sample-stage').focus({preventScroll:true});
}
const actions={
  settings(){settingsReturnJob='';showSettings();},
  'jd-match'(id){showJobMatch(id||'');},
  'jd-analyze'(){analyzeJobMatch();},
  'jd-restore'(id){if(id)showJobMatch(id);},
  goto(id){navigate(id);},
  async 'reload-latest'(){
    try {
      const fresh=await apiJson('/api/workspace');
      data=model.normalizeWorkspace(fresh.data);
      revision=fresh.revision;
      saveConflict=false;
      saveError='';
      saveState='saved';
      undo.clear();redo.clear();
      showSaveError('');
      if(page==='editor'&&!current()){activeId='';navigate('home');}
      else render();
      notify('已重新载入最新资料。');
    } catch (error) {notify(error.message,true);}
  },
  async 'retry-save'(){await saveNow();},
  'draft-delete'(id){showDraftDelete(id);},
  'draft-delete-confirm'(id){
    const resume=data.drafts.find(item=>item.id===id);
    if(!resume)return;
    data.drafts=data.drafts.filter(item=>item.id!==id);
    if(activeId===id)activeId='';
    if(templateSource===id)templateSource='';
    save();closeDialog();
    if(page==='editor'&&!current())navigate('home');else render();
    notify('简历已删除。');
  },
  'library-remove'(id){showLibraryDelete(id);},
  'library-remove-confirm'(id){
    data.library=data.library.filter(item=>item.id!==id);
    save();closeDialog();render();
    notify('已从资料库移除。');
  },
  'save-model-settings'(){return saveModelForm();},
  'test-model-settings'(){return saveModelForm({test:true});},
  async 'test-effective-model'(){
    const epoch=dialogEpoch;
    setSettingsBusy(true);
    try {
      const result=await apiJson('/api/settings/model/test',{method:'POST'});
      if(dialogIs(epoch))setModelFeedback(result.message||'连接成功。');
    } catch (error) {
      if(dialogIs(epoch))setModelFeedback(error.message,true);
    } finally {
      if(dialogIs(epoch))setSettingsBusy(false);
    }
  },
  async 'clear-model-key'(){
    try {
      modelSettings=await apiJson('/api/settings/model',{method:'DELETE'});
      await refreshModelSettings();
      render();showSettings();
      setModelFeedback('已删除保存的 API Key。');
    } catch (error) {setModelFeedback(error.message,true);}
  },
  logout(){
    if(!session.multi)return;
    openDialog('退出登录',`<p>退出本地账号后，当前窗口会回到登录页面。简历仍保存在这台电脑的本地数据目录里。</p>
      <div class="dialog-actions">${button('取消','close',{kind:'outline'})}${button('退出登录','logout-confirm',{kind:'primary'})}</div>`);
  },
  async 'logout-confirm'(){
    await apiJson('/api/auth/logout',{method:'POST'});
    location.href='/';
  },
  'import-folder'(){showImportFolder();},
  'import-start'(){return uploadImportFiles();},
  async 'import-open'(id){
    const epoch=dialogEpoch;
    try {
      await refreshModelSettings();
      const {job}=await apiJson('/api/imports/'+id);
      if(!dialog.open&&dialogEpoch===epoch)showImportJob(job);
    } catch (error) {notify(error.message,true,true);}
  },
  async 'import-retry-id'(id){
    const epoch=dialogEpoch;
    try {
      const result=await apiJson('/api/imports/'+id+'/retry',{method:'POST'});
      await refreshImportJobs();
      if(page==='home'||page==='library')render();
      if(!dialog.open&&dialogEpoch===epoch)showImportJob(result.job);
    } catch (error) {notify(error.message,true,true);}
  },
  'import-configure'(){settingsReturnJob=activeImportJob?.id||'';showSettings();},
  async 'settings-return-import'(){
    const id=settingsReturnJob;
    settingsReturnJob='';
    if(!id){closeDialog();return;}
    const epoch=dialogEpoch;
    closeDialog();
    try {
      await refreshModelSettings();
      const {job}=await apiJson('/api/imports/'+id);
      if(!dialog.open&&dialogEpoch===epoch)showImportJob(job);
    } catch (error) {notify(error.message,true,true);}
  },
  async 'import-summarize'(){
    if(!activeImportJob)return;
    const id=activeImportJob.id,epoch=dialogEpoch;
    setImportBusy(true);
    try {
      const result=await apiJson('/api/imports/'+id+'/summarize',{method:'POST'});
      await refreshImportJobs();
      if(page==='home'||page==='library')render();
      if(dialogIs(epoch)&&activeImportJob?.id===id)showImportJob(result.job);
    } catch (error) {
      notify(error.message,true,!dialogIs(epoch));
    } finally {
      if(dialogIs(epoch))setImportBusy(false);
    }
  },
  async 'import-retry'(){
    if(!activeImportJob)return;
    const id=activeImportJob.id,epoch=dialogEpoch;
    setImportBusy(true);
    try {
      const result=await apiJson('/api/imports/'+id+'/retry',{method:'POST'});
      await refreshImportJobs();
      if(page==='home'||page==='library')render();
      if(dialogIs(epoch)&&activeImportJob?.id===id)showImportJob(result.job);
    } catch (error) {
      notify(error.message,true,!dialogIs(epoch));
    } finally {
      if(dialogIs(epoch))setImportBusy(false);
    }
  },
  async 'import-reconnect'(){
    if(!activeImportJob)return;
    const id=activeImportJob.id,epoch=dialogEpoch;
    setImportBusy(true);
    try {
      const {job}=await apiJson('/api/imports/'+id);
      if(dialogIs(epoch)&&activeImportJob?.id===id)showImportJob(job);
    } catch (error) {
      notify(error.message,true,!dialogIs(epoch));
    } finally {
      if(dialogIs(epoch))setImportBusy(false);
    }
  },
  'import-delete'(id){
    const job=importJobs.find(item=>item.id===id);
    if(!job)return;
    openDialog('移除导入记录',`<p>确定移除“${esc(job.target||'文件夹导入')}”这条导入记录吗？</p>
      <p class="muted">会删除应用内保存的导入记录和上传副本，不会删除你电脑上的原始文件夹，也不会删除已生成的简历或资料。</p>
      <div class="dialog-actions">${button('取消','close',{kind:'outline'})}${button('确认移除','import-delete-confirm',{id,kind:'primary'})}</div>`);
  },
  async 'import-delete-confirm'(id){
    try {
      await apiJson('/api/imports/'+id,{method:'DELETE'});
      if(activeImportJob?.id===id){stopImportPoll();activeImportJob=null;}
      await refreshImportJobs();
      closeDialog();
      render();
      notify('已移除导入记录。');
    } catch (error) {notify(error.message,true);}
  },
  'import-create'(){createImportDraft();},
  async 'restore-backup-confirm'(){
    if(!pendingBackup)return;
    const backup=model.copy(pendingBackup);
    pendingBackup=null;
    delete backup.revision;
    const before=data;
    data=model.normalizeWorkspace(backup);
    saveError='';
    saveConflict=false;
    save();await flushSave();
    if(saveError){
      data=before;render();
      notify('恢复失败，当前资料没有改变。',true);
      return;
    }
    closeDialog();
    if(page==='editor'&&!current())navigate('home');else render();
    notify('已从备份恢复资料。');
  },
  'migrate-local'(){return migrateLocalData();},
  'migrate-later'(){localStorage.setItem('resume-workshop-migration-dismissed','1');closeDialog();},
  'sample-source'(){selectSample(null);},
  'sample-layout'(id){selectSample(id);},
  backup(){
    downloadBlob(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}),'简历工坊资料备份.json');
  },
  'jump-preview'(){setCompactPane('preview');},
  'jump-edit'(){setCompactPane('edit');},
  archive(id){archiveDraft(id,true);},
  unarchive(id){archiveDraft(id,false);},
  filter(id){
    if(filter.archived===(id==='1'))return;
    filter.archived=id==='1';
    root.querySelectorAll('[data-action=filter]').forEach(button=>{
      button.setAttribute('aria-pressed',String(button.dataset.id===id));
    });
    const list=root.querySelector('#draft-list');
    list.innerHTML=view.draftRows(data.drafts,filter.query,filter.archived,filter.sort);
    reveal(list);
  },
  'library-type'(id){
    if(libraryFilter.type===id)return;
    libraryFilter.type=id || '';
    root.querySelectorAll('[data-action=library-type]').forEach(button=>{
      button.setAttribute('aria-pressed',String(button.dataset.id===libraryFilter.type));
    });
    root.querySelector('#library-list').innerHTML=view.libraryRows(data.library,data.drafts,libraryFilter);
    reveal(root.querySelector('#library-list'));
  },
  fit(){fitSheet=false;zoom=1;refreshPreview(true);},
  'fit-sheet'(){
    fitSheet=!fitSheet;
    zoom=1;
    const index=Number(root.querySelector('#preview-jump')?.value || 0);
    refreshPreview(false,index);
  },
  'first-entry'(){
    const resume=current();
    compactPane='edit';
    panel='entries';
    if(resume.hidden.includes('entries'))actions.reveal();
    if(!resume.entries.length)actions['entry-add']();
    else focusPanel('entries','.editing input');
  },
  reveal(){edit(r=>r.hidden=r.hidden.filter(key=>key!==panel));},
  fix(id){
    closeDialog();
    if(id==='entries')focusPanel(id,'[data-action="entry-confirm"]');
    else if(id==='shapes')focusPanel(id,'.shape-detail summary');
    else focusPanel('profile','[data-bind="ep:'+id+'"]');
  },
  start(){startWizard();},
  'start-type'(id){startWizard(id);},
  blank(){addResume(model.draft());},
  open(id){
    const [draftId,panelKey,focusKey]=String(id||'').split('|');
    const resume=data.drafts.find(r=>r.id===draftId);
    if(resume)openResume(resume,panelKey,focusKey);
  },
  copy(id){
    const r=data.drafts.find(item=>item.id===id);
    openDialog('复制简历',`${input('副本名称','copy-name',r.name+'（副本）')}${button('创建副本','copy-confirm',{id,kind:'primary'})}`);
  },
  'copy-confirm'(id){
    const r=data.drafts.find(item=>item.id===id);
    addResume(model.duplicate(r,dialog.querySelector('[data-bind=copy-name]').value.trim() || r.name+'（副本）'));
  },
  close:closeDialog,
  'wizard-add'(){
    w().entries.push(model.experience());
    save();
    render();
    const row=root.querySelector('.wizard-fields .editor-group:last-of-type');
    row.querySelector('select').focus();
    reveal(row);
  },
  'wizard-remove'(id){
    const wizard=w();
    const index=wizard.entries.findIndex(item=>item.id===id);
    if(index<0 || wizard.entries.length===1)return;
    wizard.removed ||= [];
    const [entry]=wizard.entries.splice(index,1);
    wizard.removed.push({entry,index,review:wizard.review[id]});
    delete wizard.review[id];
    save();
    render();
    const restore=root.querySelector('[data-action=wizard-restore]');
    restore.focus();
    reveal(restore);
  },
  'wizard-restore'(){
    const wizard=w();
    const removed=wizard.removed?.pop();
    if(!removed)return;
    const {entry,index,review}=removed;
    if(wizard.entries.some(item=>item.id===entry.id))entry.id=model.uid();
    wizard.entries.splice(index,0,entry);
    if(review)wizard.review[entry.id]=review;
    save();
    render();
    const field=root.querySelector('[data-bind="w:'+entry.id+':raw"]');
    field.focus();
    reveal(field.closest('section'));
  },
  'review-switch'(id){
    const review=w().review[id];
    [review.text,review.alternative]=[review.alternative,review.text];
    review.showingLatest=!review.showingLatest;
    review.choice='pending';
    save();
    const field=root.querySelector('[data-bind="review:'+id+'"]');
    field.value=review.text;
    const section=field.closest('section');
    section.querySelectorAll('input[type=radio]').forEach(input=>input.checked=false);
    updateReviewCount();
    section.querySelector('[data-action=review-switch] span').textContent=view.reviewSwitchLabel(review);
    reveal(field);
  },
  'wizard-back'(){wizardStep(w().step===3 && w().skipQuestions?1:w().step-1);},
  'wizard-manual'(){if(w().step===2)prepareReview();else finishWizard(true);},
  'wizard-next'(){
    switch(w().step){
      case 0: wizardStep(1);break;
      case 1:
        const incomplete=w().entries.find(e=>!e.raw.trim() && e.title.trim());
        if(incomplete || !w().entries.some(e=>e.raw.trim())) {
          const entry=incomplete || w().entries[0];
          const field=root.querySelector('[data-bind="w:'+entry.id+':raw"]');
          field.setAttribute('aria-invalid','true');
          field.focus();
          notify('请补充这段经历的描述，例如你具体完成了什么。',true);
          return;
        }
        w().prompts=Object.fromEntries(w().entries.map(e=>[e.id,model.questions(e,true)]));
        w().skipQuestions=w().entries.every(e=>!e.raw.trim() || !w().prompts[e.id].length);
        if(w().skipQuestions)prepareReview();
        else wizardStep(2);
        break;
      case 2: prepareReview();break;
      case 3: finishWizard();break;
    }
  },
  'library-new'(type){showLibraryForm(model.experience(type || libraryFilter.type || 'course'));},
  'library-edit'(id){showLibraryForm(data.library.find(e=>e.id===id));},
  'library-save'(){
    if (!libraryDraft.raw.trim()) {notify('请填写经历描述。',true);return;}
    const entry={...libraryDraft,updated:model.now()};
    const index=data.library.findIndex(e=>e.id===entry.id);
    if (index<0) data.library.unshift(entry); else data.library[index]=entry;
    const selected=[...dialog.querySelectorAll('[name=update-resume]:checked')].map(el=>el.value);
    data.drafts.filter(r=>selected.includes(r.id)).forEach(r=>{
      recordEdit(r);
      r.entries=r.entries.map(item=>item.source===entry.id?{...model.resumeEntry(entry),id:item.id,confirmed:false}:item);
      r.updated=model.now();
    });
    libraryFilter.query='';
    if(libraryFilter.type)libraryFilter.type=entry.type;
    save(); closeDialog();render();
  },
  reuse(){
    openDialog('复用经历资料',data.library.length?data.library.map(item=>`<div class="record"><div class="grow"><strong>${esc(item.title || model.types[item.type])}</strong><p class="excerpt">${esc(item.raw)}</p></div>${button('添加','reuse-confirm',{id:item.id,kind:'outline'})}</div>`).join(''):'<p>资料库还是空的。填写过的经历会在生成初稿后保存。</p>');
  },
  'reuse-confirm'(id){
    const item=data.library.find(e=>e.id===id);
    if(page==='wizard'){
      if(w().entries.some(e=>e.id===id)){notify('这段经历已添加。',true);return;}
      w().entries=w().entries.filter(e=>e.raw.trim() || e.title.trim());
      w().entries.push(model.copy(item)); save();render();
    } else edit(r=>r.entries.push({...model.resumeEntry(item),confirmed:false}));
    closeDialog();
  },
  'template-retry'(){paintTemplates();},
  'template-preview'(id){showTemplate(allTemplates().find(t=>t.id===id));},
  'compare-option'(id){
    const select=dialog.querySelector('#compare-layout');
    select.value=id;
    select.dispatchEvent(new Event('change',{bubbles:true}));
  },
  swatch(color){
    const field=root.querySelector('[data-bind="style:color"]');
    if(field.value===color)return;
    lastEdit='';
    field.value=color;
    field.dispatchEvent(new Event('input',{bubbles:true}));
  },
  'import-template':showImport,
  'example-template'(){
    const {name,layout,color,size,leading}=model.templates[0];
    downloadBlob(new Blob([JSON.stringify({schema:1,name,layout,color,size,leading},null,2)],{type:'application/json'}),'简历模板示例.json');
  },
  'confirm-import'(){data.custom.push(pendingTemplate);save();closeDialog();render();},
  'template-zoom'(){
    comparison.expanded=!comparison.expanded;
    drawComparison();
    dialog.querySelector('#template-preview').scrollLeft=0;
  },
  'copy-template'(){
    const source=comparison.source;
    const copy=model.duplicate(source,(source.name || '未命名简历')+' · '+pendingTemplate.name);
    applyTemplate(copy,pendingTemplate);
    addResume(copy);
  },
  'apply-template'(){
    const draft=comparison.source;
    recordEdit(draft);
    applyTemplate(draft,pendingTemplate);
    draft.updated=model.now();
    save();
    openResume(draft);
  },
  'new-template'(){
    if(!allTemplates().some(t=>t.id===pendingTemplate.id))data.custom.push(pendingTemplate);
    const r=model.draft();applyTemplate(r,pendingTemplate);addResume(r);
  },
  panel(id){
    if(panel===id)return;
    panel=id;render();
    root.querySelector('.editing').classList.add('panel-arrival');
    const target=matchMedia('(max-width:720px)').matches?'#compact-module':'.module-nav [aria-current=true]';
    root.querySelector(target).focus();
  },
  'entry-add'(){
    const id=model.uid();
    edit(r=>r.entries.push({id,title:'',organization:'',role:'',start:'',end:'',text:'',raw:'',sourceFile:'',confirmed:true}));
    const group=root.querySelector('.editing [data-entry="'+id+'"]');
    group.querySelector('input').focus();
    reveal(group);
  },
  'entry-up'(id){moveEditorRow('entry',id,-1);},
  'entry-down'(id){moveEditorRow('entry',id,1);},
  'entry-remove'(id){edit(r=>r.entries=r.entries.filter(e=>e.id!==id));},
  'entry-confirm'(id){edit(r=>r.entries.find(e=>e.id===id).confirmed=true);},
  'internship-add'(){
    const id=model.uid();
    edit(r=>r.internships.push({id,organization:'',role:'',start:'',end:'',text:'',sourceFile:'',sourceQuote:''}));
    const group=root.querySelector('.editing [data-internship="'+id+'"]');
    group?.querySelector('input')?.focus();
    if(group)reveal(group);
  },
  'internship-remove'(id){edit(r=>r.internships=r.internships.filter(e=>e.id!==id));},
  'skill-add'(){edit(r=>r.skills.push(''));focusLast('.editing .string-list .compact-edit-row input');},
  'skill-remove'(id){edit(r=>r.skills.splice(Number(id),1));},
  'award-add'(){edit(r=>r.awards.push(''));focusLast('.editing .string-list .compact-edit-row input');},
  'award-remove'(id){edit(r=>r.awards.splice(Number(id),1));},
  'custom-add'(){
    const id=model.uid();
    edit(r=>r.customSections.push({id,title:'',text:''}));
    const group=root.querySelector('.editing [data-custom="'+id+'"]');
    group?.querySelector('input')?.focus();
    if(group)reveal(group);
  },
  'custom-remove'(id){edit(r=>r.customSections=r.customSections.filter(e=>e.id!==id));},
  'section-up'(id){moveEditorRow('section',id,-1);},
  'section-down'(id){moveEditorRow('section',id,1);},
  'shape-add'(id){
    if(id==='image'){openDialog('添加图片',files('图片（PNG、JPG 或 WebP，最大 1 MB）','shape-file','.png,.jpg,.jpeg,.webp'));return;}
    newShape(id);
  },
  'shape-left'(id){edit(r=>r.shapes.find(s=>s.id===id).x=54,id);},
  'shape-center'(id){edit(r=>{const s=r.shapes.find(s=>s.id===id);s.x=Math.round((794-s.w)/2);},id);},
  'shape-right'(id){edit(r=>{const s=r.shapes.find(s=>s.id===id);s.x=794-54-s.w;},id);},
  'shape-up'(id){edit(r=>reorder(r.shapes,r.shapes.findIndex(s=>s.id===id),1),id);},
  'shape-down'(id){edit(r=>reorder(r.shapes,r.shapes.findIndex(s=>s.id===id),-1),id);},
  'shape-remove'(id){edit(r=>r.shapes=r.shapes.filter(s=>s.id!==id));},
  undo(){changeHistory(undo,redo);},
  redo(){changeHistory(redo,undo);},
  history:showHistory,
  'save-version'(){
    const r=current();
    r.history.unshift(model.snapshot(r,dialog.querySelector('[data-bind=history-note]').value.trim()));
    save();showHistory();
  },
  'view-version'(id){
    const v=current().history.find(item=>item.id===id);
    const changes=model.changedSections(current(),v.content);
    openDialog('历史版本',`<p>${changes.length?'与当前稿有差异的内容包括 '+changes.join('、'):'内容与当前稿一致。'}</p><p>${model.dateLabel(v.at)}　${esc(v.note)}</p><div class="preview-scroll dialog-preview" id="version-preview"></div>
      <div class="dialog-actions">${button('返回记录','history',{kind:'outline'})}${button('恢复此版本','restore',{id,kind:'primary'})}</div>`,true);
    showPages(dialog.querySelector('#version-preview'),paginate(v.content),0.82);
  },
  restore(id){
    const r=current(),v=r.history.find(item=>item.id===id);
    recordEdit(r);
    data.drafts[data.drafts.indexOf(r)]=model.restore(r,v);save();closeDialog();render();
    notify('已恢复历史版本。恢复前的稿件已记录。');
  },
  'zoom-in'(){fitSheet=false;zoom=Math.min(2,zoom+.15);refreshPreview(true);},
  'zoom-out'(){fitSheet=false;zoom=Math.max(.55,zoom-.15);refreshPreview(true);},
  download:showDownload,
  'download-zoom-in'(){scaleDownload(.15);},
  'download-zoom-out'(){scaleDownload(-.15);},
  export:exportPdf,
  'export-word':exportWord,
  download(){showDownload();},
  print:printPdf
};
document.addEventListener('click',event=>{
  const action=event.target.closest('[data-action]');
  if(action) {
    const key=action.dataset.action;
    if(action.disabled||action.getAttribute('aria-disabled')==='true')return;
    const handler=Object.hasOwn(actions,key)?actions[key]:null;
    if(typeof handler!=='function'){
      console.error('Unknown action:',key);
      notify('此功能暂不可用，请刷新或反馈问题。',true);
      return;
    }
    try {
      const result=handler(action.dataset.id);
      if(result&&typeof result.then==='function')result.catch(error=>reportActionError(key,error));
    } catch(error) {reportActionError(key,error);}
    return;
  }
  const block=event.target.closest('#editor-preview [data-section]');
  if(block){
    const selector=block.dataset.entry?'[data-entry="'+block.dataset.entry+'"] textarea':'.editing input,.editing textarea';
    focusPanel(block.dataset.section,selector);
  }
});
document.addEventListener('focusin',event=>{
  if(event.target.dataset.bind!==lastEdit)lastEdit='';
  if(page==='editor')markSelection();
});
document.addEventListener('input',event=>{
  const el=event.target,key=el.dataset.bind;
  if(el.hasAttribute('aria-invalid'))el.removeAttribute('aria-invalid');
  if(el.id==='library-search'){
    libraryFilter.query=el.value;
    root.querySelector('#library-list').innerHTML=view.libraryRows(data.library,data.drafts,libraryFilter);
    return;
  }
  if(el.id==='draft-search' || el.id==='draft-sort'){
    filter[el.id==='draft-search'?'query':'sort']=el.value;
    root.querySelector('#draft-list').innerHTML=view.draftRows(data.drafts,filter.query,filter.archived,filter.sort);
    return;
  }
  if(el.id==='import-search'){
    importFilter.query=el.value;
    root.querySelector('#import-history-list').innerHTML=view.importRows(importJobs,{limit:null,query:importFilter.query,status:importFilter.status,allowDelete:true});
    return;
  }
  if(!key)return;
  const [scope,id,field]=key.split(':');
  const value=el.type==='number'?Number(el.value):el.value;
  if(el.type==='number' && (!el.value || !el.validity.valid))return;
  if (['p','w','review','decision'].includes(scope)) {
    if(scope==='p')w().profile[id]=value;
    if(scope==='w'){
      const entry=w().entries.find(e=>e.id===id);
      entry[field]=value;
      if(field==='type')view.refreshExample(el.closest('section'),value);
      if(field==='raw' && value.trim())notice.hidden=true;
    }
    if(scope==='review'){
      w().review[id].text=value;
      w().review[id].choice='accept';
      const decision=el.closest('section').querySelector('[data-bind^=decision]');
      decision.checked=true;
      decision.removeAttribute('aria-invalid');
    }
    if(scope==='decision')w().review[id].choice=value;
    if(scope==='review'||scope==='decision'){
      el.closest('section').querySelectorAll('[aria-invalid]').forEach(control=>control.removeAttribute('aria-invalid'));
      notice.hidden=true;
      updateReviewCount();
    }
    save(); return;
  }
  if(scope==='l'){
    libraryDraft[id]=value;
    if(id==='type')view.refreshExample(dialog,value);
    return;
  }
  if(!['ep','draft','entry','internship','skill','award','custom','style','visible','shape','template'].includes(scope))return;
  const r=current();
  if (lastEdit!==key || ['template','visible'].includes(scope)){recordEdit(r);lastEdit=key;}
  if(scope==='ep')r.profile[id]=value;
  if(scope==='ep' && (id==='name'||id==='contact'))view.updateRequiredFields(root,r.profile);
  if(scope==='draft')r[id]=value;
  if(scope==='entry')r.entries.find(e=>e.id===id)[field]=value;
  if(scope==='internship')r.internships.find(e=>e.id===id)[field]=value;
  if(scope==='skill')r.skills[Number(id)]=value;
  if(scope==='award')r.awards[Number(id)]=value;
  if(scope==='custom')r.customSections.find(e=>e.id===id)[field]=value;
  if(scope==='style')r.style[id]=value;
  if(scope==='shape')r.shapes.find(s=>s.id===id)[field]=value;
  if(scope==='visible')r.hidden=el.checked?r.hidden.filter(k=>k!==id):[...new Set([...r.hidden,id])];
  if(scope==='template')applyTemplate(r,allTemplates().find(t=>t.id===value));
  commitEdit(r);
  if(scope==='draft' && id==='name')root.querySelector('#draft-heading').textContent=value || '未命名简历';
  if(scope==='template'){
    for(const control of root.querySelectorAll('[data-bind^="style:"]')){
      control.value=r.style[control.dataset.bind.split(':')[1]];
    }
    reveal(root.querySelector('#editor-preview'));
  }
  if(scope==='template'||key==='style:color'){
    root.querySelectorAll('.swatch').forEach(control=>{
      control.setAttribute('aria-pressed',String(control.dataset.id===r.style.color.toLowerCase()));
    });
  }
});
document.addEventListener('focusout',event=>{
  const el=event.target;
  if(el.type!=='number' || !el.dataset.bind || (el.value && el.validity.valid))return;
  const [scope,id,key]=el.dataset.bind.split(':');
  const r=current();
  el.value=scope==='style'?r.style[id]:r.shapes.find(s=>s.id===id)[key];
  notify('请输入 '+el.min+' 至 '+el.max+' 之间的有效数值，已恢复上次设置。',true);
});
document.addEventListener('change',async event=>{
  const el=event.target;
  if(el.id==='template-source'){
    templateSource=el.value;
    paintTemplates();
    reveal(root.querySelector('.template-grid'));
    return;
  }
  if(el.id==='compare-layout'){
    pendingTemplate=allTemplates().find(t=>t.id===el.value);
    dialog.querySelectorAll('[data-action=compare-option]').forEach(item=>item.setAttribute('aria-pressed',String(item.dataset.id===el.value)));
    comparison.layout=layoutFor(comparison.source,pendingTemplate);
    drawComparison();
    const preview=dialog.querySelector('#template-preview');
    preview.scrollTo(0,0);
    reveal(preview.firstElementChild);
    return;
  }
  if(el.id==='import-status'){
    importFilter.status=el.value;
    root.querySelector('#import-history-list').innerHTML=view.importRows(importJobs,{limit:null,query:importFilter.query,status:importFilter.status,allowDelete:true});
    return;
  }
  if(el.id==='jd-source'){
    const currentText=dialog.querySelector('#jd-text')?.value||'';
    showJobMatch(el.value,currentText);
    return;
  }
  if(el.id==='model-provider'){
    const preset=view.providerPreset(el.value);
    const base=dialog.querySelector('#model-base');
    const model=dialog.querySelector('#model-name');
    if(base)base.value=preset.baseUrl;
    if(model){
      model.value=preset.model;
      model.placeholder=el.value==='doubao'?'例如 你的方舟推理接入点 ID':el.value==='ollama'?'例如 qwen2.5:7b':'例如 deepseek-chat';
    }
    const hint=dialog.querySelector('.provider-hint');
    if(hint)hint.hidden=el.value!=='doubao';
    return;
  }
  if(el.id==='import-folder'||el.id==='import-files'){
    pendingImportFiles=[...(el.files||[])];
    updateImportSelection();
    el.value='';
    return;
  }
  if(el.id==='backup-file'){
    const backup=el.files?.[0];
    el.value='';
    if(!backup)return;
    try {
      if(backup.size>40*1024*1024)throw Error('备份文件过大。');
      const parsed=JSON.parse(await backup.text());
      if(!parsed||!Array.isArray(parsed.drafts)||!Array.isArray(parsed.library)||!Array.isArray(parsed.custom))throw Error('备份文件格式无效。');
      pendingBackup=parsed;
      openDialog('恢复资料备份',`<p>将用备份“${esc(backup.name)}”覆盖当前工作区的简历、经历、模板和版本记录。</p>
        <p class="muted">覆盖后无法从当前页面撤销。建议先把当前资料下载为备份。导入任务和 API 设置不会包含在恢复中。</p>
        <div class="dialog-actions">${button('取消','close',{kind:'outline'})}${button('确认覆盖当前资料','restore-backup-confirm',{kind:'primary'})}</div>`);
    } catch (error) {notify(error.message||'无法读取备份文件。',true);}
    return;
  }
  const file=el.files?.[0];
  if(!file)return;
  try {
    if(el.id==='shape-file'){
      const src=await readImage(file);if(!el.isConnected)return;
      closeDialog();newShape('image',src);
    }
    if(el.id==='template-file'){
      if(/\.json$/i.test(file.name)){
        if(file.size>16000)throw Error('模板文件过大。');
        let config;
        try {config=JSON.parse(await file.text());} catch {throw Error('模板文件不是有效的 JSON。');}
        if(el.isConnected)showTemplate(model.importTemplate(config),true);
      } else {
        if(/\.pdf$/i.test(file.name)){
          if(file.size>12_000_000 || await file.slice(0,5).text()!=='%PDF-')throw Error('请选择有效且小于 12 MB 的 PDF。');
        } else await readImage(file);
        if(!el.isConnected)return;
        reference={name:file.name,type:/\.pdf$/i.test(file.name)?'application/pdf':file.type};
        referenceURL=URL.createObjectURL(new Blob([file],{type:reference.type}));updateReference();
      }
    }
  } catch(error){notify(error.message || '无法读取文件，请重试。',true);}
  finally {el.value='';}
});
root.addEventListener('pointerdown',event=>{
  const el=event.target.closest('#editor-preview [data-shape]');
  if(!el || event.button!==0)return;
  const shape=current().shapes.find(s=>s.id===el.dataset.shape);
  const scale=el.closest('.resume-page').getBoundingClientRect().width/794;
  el.setPointerCapture(event.pointerId);
  dragging={el,shape,scale,x:event.clientX,y:event.clientY,baseX:shape.x,baseY:shape.y,id:activeId};
});
root.addEventListener('pointermove',event=>{
  if(!dragging)return;
  const d=dragging;
  d.nextX=Math.round(d.baseX+(event.clientX-d.x)/d.scale);
  d.nextY=Math.round(d.baseY+(event.clientY-d.y)/d.scale);
  d.el.style.left=d.nextX+'px'; d.el.style.top=d.nextY+'px';
});
function endDrag(cancelled=false){
  if(!dragging)return;
  const d=dragging;dragging=null;
  if(d.id!==activeId)return;
  if(!cancelled && d.nextX!==undefined && (d.nextX!==d.baseX || d.nextY!==d.baseY)){
    recordEdit(current());d.shape.x=d.nextX;d.shape.y=d.nextY;commitEdit(current());
  }
  panel='shapes';render(d.shape.id);
}
root.addEventListener('pointerup',()=>endDrag());
root.addEventListener('pointercancel',()=>endDrag(true));
document.addEventListener('keydown',event=>{
  if(page!=='editor'||dialog.open||event.isComposing||!(event.ctrlKey||event.metaKey))return;
  const key=event.key.toLowerCase();
  if(key==='s'){event.preventDefault();saveNow().then(ok=>notify(ok?'已保存到本地数据目录。':'保存失败，请查看页面提示。',!ok));return;}
  if(event.target.matches('textarea,input,select'))return;
  if(key==='z'||key==='y'){
    event.preventDefault();
    if(key==='y'||event.shiftKey)actions.redo();else actions.undo();
  }
});
window.addEventListener('error',event=>{if(event.error)reportUnexpectedError(event.error,'window');});
window.addEventListener('unhandledrejection',event=>reportUnexpectedError(event.reason,'promise'));
window.addEventListener('hashchange',route);
window.addEventListener('resize',()=>{if(!dragging)refreshPreview(true);drawComparison();});
route();
if(workspaceNormalized)save();
offerLocalMigration();
