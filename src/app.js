import {trashChanges,backupBlob} from './restore.js';
import * as model from './model.js';
import {session,persist,retryPersist,decorate,onInterviewAccepted,discardInterview} from './services.js';
import * as view from './views.js';
import {icon,esc,button,input,downloadBlob,setupHints,watchSections,confirmRemoval} from './ui.js';
import {paginate,showPages,imageData,hasPreviewContent} from './preview.js';

const extensions=session.extended?await import('./tools.js'):null;
const root=document.querySelector('#app');
document.querySelector('#skip').onclick=e=>{
  e.preventDefault();root.querySelector('main')?.focus();
};
const dialog=document.querySelector('#dialog');
const notice=document.querySelector('#notice');
const hideHint=setupHints(root);
const observeSections=watchSections(root);
const storageKey=window.Pocket?'resume-workshop-v1':'resume-workshop-v2';
const loaded=model.readStorage({getItem:key=>session.id?session.raw:window.localStorage.getItem(storageKey)});
let revision=loaded.data.revision;
let saveError=loaded.error;
const data=loaded.data;
const storageBlocked=Boolean(loaded.error);
const undo=new Map();
const redo=new Map();
const filter={query:'',archived:false,sort:'recent'};
const libraryFilter={type:'',query:'',usage:''};
let templateSource='', comparison,templateGroup='general';
const samplePages=new Map();
const favorites=()=>Array.isArray(data.favorites)?data.favorites:[];
function gallery(){
  const list=allTemplates();
  switch(templateGroup){
    case 'custom':return data.custom;
    case 'special':return model.templates.slice(3);
    case 'favorite':return list.filter(t=>favorites().includes(t.id));
    case 'recent':return [...new Set([...data.drafts].sort((a,b)=>b.updated.localeCompare(a.updated)).map(d=>d.template))]
      .map(id=>list.find(t=>t.id===id)).filter(Boolean).slice(0,3);
    default:return list.slice(0,3);
  }
}
const selectedDraft=()=>page==='templates'?data.drafts.find(r=>r.id===templateSource && !r.archived):undefined;
let previewPosition=0, fitSheet=false, requestedPanel='', requestedField='';
let compactPane='edit';
let lastEdit='';
let page='home', activeId='', panel='profile', zoom=1, downloadZoom=1;
let libraryDraft, pendingTemplate, reference, referenceURL, downloadState, dragging;
let noticeTimer, frame, previewTimer, modalFocus;
let exporting=false;
const current=()=>data.drafts.find(r=>r.id===activeId);
const allTemplates=()=>[...model.templates,...data.custom];
const w=()=>data.wizard;

function expireNotice(delay){
  clearTimeout(noticeTimer);
  noticeTimer=setTimeout(()=>{
    if(!notice.matches(':hover,:focus-within'))notice.hidden=true;
  },delay);
}
notice.addEventListener('pointerleave',()=>expireNotice(3500));
notice.addEventListener('focusout',()=>expireNotice(3500));
function notify(message, error=false,undoAction=null) {
  clearTimeout(noticeTimer);
  if (dialog.open && error) {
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
  notice.innerHTML=`<span>${esc(message)}</span>${undoAction?'<button type="button" class="notice-undo">撤销</button>':''}<button class="notice-close" aria-label="关闭提示">${icon('close',16)}</button>`;
  notice.querySelector('.notice-close').onclick=()=>{notice.hidden=true;};
  if(undoAction)notice.querySelector('.notice-undo').onclick=()=>{
    notice.hidden=true;
    undoAction();
  };
  expireNotice(undoAction?9000:error?7000:3500);
}
// Reflect the real storage queue. A late response may belong to an older edit.
let savingRevision;
function paintSaveState(){
  const status=root.querySelector('.save-state');
  if(!status)return;
  const label=saveError?'未保存':savingRevision?'正在保存…':revision?'已保存':'';
  status.classList.toggle('save-failed',!!saveError);
  if(status.textContent!==label)status.textContent=label;
}
function showSaveError(message){
  saveError=message;
  paintSaveState();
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
    (storageBlocked?'':button('重试保存','retry-save',{kind:'outline'})+button('载入最新版本','reload-save',{kind:'outline'}));
  if(dialog.open)notify(message,true);
}
function stale(raw){
  if(!raw)return Boolean(revision);
  return JSON.parse(raw).revision!==revision;
}
const conflict='另一窗口已更新资料。请下载备份或载入最新版本。';
function save(changes={}) {
  if(storageBlocked)return;
  if(session.id){
    const previous=revision;
    revision=model.uid();
    Object.assign(data,changes,{revision});
    session.raw=true;
    const pending=persist(data,previous,showSaveError);
    const token=savingRevision=revision;
    paintSaveState();
    pending.then(()=>{
      if(savingRevision===token){savingRevision=null;paintSaveState();}
    });
    return pending;
  }
  try {
    if(stale(localStorage.getItem(storageKey))){showSaveError(conflict);return;}
    const next=model.uid();
    localStorage.setItem(storageKey,JSON.stringify({...data,...changes,revision:next}));
    Object.assign(data,changes);
    revision=next;
    data.revision=next;
    paintSaveState();
    if(saveError)showSaveError('');
    return true;
  } catch {showSaveError('存储空间不足或不可用，当前修改只保留在此窗口。');}
}
window.addEventListener('storage',event=>{
  if(session.id)return;
  if(event.key===storageKey || event.key===null){
    try {if(stale(localStorage.getItem(storageKey)))showSaveError(conflict);}
    catch {showSaveError('无法读取最新资料，保存已暂停。');}
  }
});
window.addEventListener('beforeunload',event=>{
  if(saveError){event.preventDefault();event.returnValue=true;}
});
function navigate(to) {
  if (location.hash==='#'+to) route();
  else location.hash=to;
}
const workingKey=storageKey+':working:'+(session.id||'guest');
let workingId='',deliveryId='';
try{workingId=localStorage.getItem(workingKey)||'';}catch{}
if(!data.drafts.some(r=>r.id===workingId&&!r.archived))workingId='';
if(workingId)filter.selected=workingId;
function selectWorkingDraft(id){
  workingId=id||'';
  try{
    if(workingId)localStorage.setItem(workingKey,workingId);
    else localStorage.removeItem(workingKey);
  }catch{}
  if(workingId)filter.selected=workingId;
}
function workingDraft(){
  return data.drafts.find(r=>r.id===workingId&&!r.archived);
}
const editorKey=id=>workingKey+':editor:'+id;
function rememberEditor(){
  if(page!=='editor'||!current()||current().archived)return;
  const scroll=root.querySelector('.editing')?.scrollTop||0;
  const preview=root.querySelector('#editor-preview')?.scrollTop||0;
  try{sessionStorage.setItem(editorKey(activeId),JSON.stringify({panel,zoom,fitSheet,scroll,preview}));}catch{}
}
window.addEventListener('pagehide',rememberEditor);
function route() {
  rememberEditor();
  notice.hidden=true;
  closeDialog();
  const oldPage=page;
  let resumeScroll=0;
  if(oldPage!=='library')libraryFilter.target='';
  const oldTab=root.querySelector('.sidebar [aria-current]');
  const oldLeft=oldTab?.getBoundingClientRect().left;
  const fromNavigation=document.activeElement.closest('.sidebar nav a');
  const [next,id]=location.hash.slice(1).split('/');
  const previous=activeId;
  page=extensions&&(!next||next==='workbench')?'workbench':Object.hasOwn(view.tabs,next)?next:'home';
  if(page==='home'&&['workbench','editor'].includes(oldPage)){
    filter.archived=!data.drafts.some(r=>!r.archived)&&data.drafts.length>0;
    filter.query='';
  }
  if(next==='create')page='create';
  if (next==='wizard' && w()) page='wizard';
  if (next==='editor' && data.drafts.some(r=>r.id===id&&!r.archived)) {
    page='editor'; activeId=id;selectWorkingDraft(id);
    if(previous!==id||oldPage!=='editor'){
      let state={};
      try{state=JSON.parse(sessionStorage.getItem(editorKey(id)))||{};}catch{}
      previewPosition=Number(state.preview)||0;
      panel=Object.hasOwn(view.panels,state.panel)?state.panel:'profile';
      fitSheet=!!state.fitSheet;zoom=Math.max(.55,Math.min(2,Number(state.zoom)||1));compactPane='edit';
      if(!requestedPanel)resumeScroll=Number(state.scroll)||0;
    }
  }
  if(page==='editor' && requestedPanel){panel=requestedPanel;compactPane='edit';}
  requestedPanel='';
  if(page==='templates')templateGroup='general';
  if(page==='templates'){
    const latest=data.drafts.filter(r=>!r.archived).sort((a,b)=>b.updated.localeCompare(a.updated))[0];
    const requested=data.drafts.find(r=>r.id===id&&!r.archived);
    templateSource=requested?.id??workingDraft()?.id??(latest && hasPreviewContent(latest)?latest.id:'');
  }
  window.scrollTo(0,0);
  render();
  if(resumeScroll&&page==='editor')root.querySelector('.editing').scrollTop=resumeScroll;
  if(deliveryId){
    const show=page==='editor'&&activeId===deliveryId;
    deliveryId='';
    if(show){showDownload();return;}
  }
  const main=root.querySelector('main');
  const tab=root.querySelector('.sidebar [aria-current]');
  if(!tab)return;
  if(!oldTab){
    root.querySelector('.app-shell').classList.add('first-visit');
    return;
  }
  if(fromNavigation)tab.focus({preventScroll:true});
  else {
    main.tabIndex=-1;
    main.focus({preventScroll:true});
  }
  if(page==='editor'&&requestedField){
    const field=root.querySelector('.editing '+requestedField);
    requestedField='';
    if(field?.closest('.folded'))foldEntry(field.closest('.folded'),false);
    field?.focus({preventScroll:true});
    field?.scrollIntoView({block:'nearest'});
  }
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
  if(pendingExperience&&page==='wizard'){
    const field=[...main.querySelectorAll('.wizard-fields textarea')].find(el=>el.dataset.bind==='w:'+pendingExperience+':raw');
    field?.focus({preventScroll:true});
    field?.closest('.editor-group')?.scrollIntoView({block:'center'});
  }
  pendingExperience='';
}
function reveal(element){
  if(!element || matchMedia('(prefers-reduced-motion: reduce)').matches)return;
  element.getAnimations().filter(animation=>animation.id==='reveal').forEach(animation=>animation.cancel());
  element.animate([{opacity:.55,translate:'0 6px'},{opacity:1,translate:'0 0'}],
    {id:'reveal',duration:210,easing:'cubic-bezier(.2,.75,.25,1)'});
}
function render(openShape='') {
  if(session.lan&&!session.id){
    root.innerHTML='<main class="standard"><h1>简历工坊</h1><p>登录后访问你的简历和经历。</p><button class="button primary" data-tool="account">登录或注册</button></main>';
    return;
  }
  hideHint();
  document.querySelector('#remove-prompt[open]')?.dispatchEvent(new Event('cancel'));
  sheetObserver.disconnect();
  lastEdit='';
  const previousScroll=root.querySelector('.editing')?.scrollTop || 0;
  const previousPanel=root.querySelector('.module-nav [aria-current=true]')?.dataset.id;
  const oldPreview=root.querySelector('#editor-preview');
  if(oldPreview?.clientWidth && oldPreview.dataset.owner===activeId)previewPosition=oldPreview.scrollTop;
  const folded=previousPanel===panel&&oldPreview?.dataset.owner===activeId?
    new Set([...root.querySelectorAll('.editing .folded')].map(el=>el.dataset.entry)):new Set();
  const expanded=[...root.querySelectorAll('.shape-detail[open]')].map(el=>el.id);
  const pages={
    home:()=>view.versions(data,filter),
    create:()=>view.creation(data,allTemplates()),
    workbench:()=>'<div class="workbench"></div>',
    library:()=>view.libraryView(data.library,data.drafts,libraryFilter,extensions&&location.hash==='#library/imports'),
    templates:()=>view.templateCenter(gallery(),data.drafts,templateSource,templateGroup,data.custom.length),
    wizard:()=>view.wizardView(w(),data.library.length>0),
    editor:()=>view.editorView(current(),panel,undo.get(activeId)?.length,allTemplates(),redo.get(activeId)?.length)
  };
  root.innerHTML=view.shell(page,pages[page]());
  if(extensions){
    const nav=root.querySelector('.sidebar nav');
    const bench=document.createElement('a');
    bench.href='#workbench';bench.innerHTML=icon('home',18)+'工作台';
    if(['workbench','editor','wizard','create'].includes(page)){
      const back=root.querySelector('.editor-heading a,.wizard>a');
      if(back){back.href='#workbench';back.lastChild.textContent='返回工作台';}
      nav.querySelector('[aria-current]')?.removeAttribute('aria-current');
      bench.setAttribute('aria-current','page');
    }
    nav.querySelector('[href="#home"]').innerHTML=icon('logo',18)+'我的简历';
    nav.prepend(bench);
    const brand=root.querySelector('.brand');
    if(brand){
      brand.href='#workbench';
      brand.querySelector('.workshop-mark').outerHTML='<img src="/src/workshop.svg" width="40" height="40" alt="">';
    }
  }
  decorate(root,()=>page==='editor'?current():selectedDraft(),()=>data.library);
  root.querySelector('#zoom-label')?.removeAttribute('title');
  root.querySelector('[data-action=zoom-in]')?.setAttribute('aria-label','放大预览');
  root.querySelector('[data-action=zoom-out]')?.setAttribute('aria-label','缩小预览');
  extensions?.mount({root,page,data,workingId,selectWorkingDraft,current,dialog,save,render,notify,openDialog,closeDialog,openResume,addResume,actions,sampleResume,layoutFor,delivery:draft=>{deliveryId=draft.id;openResume(draft);},openSection:(draft,key,field)=>{requestedPanel=key;
    const pending=model.pendingEntries(draft)[0];
    requestedField=field?field:key==='profile'?'[data-bind="ep:'+(draft.profile.name.trim()?'contact':'name')+'"]':
      pending?.key===key?'[data-entry="'+CSS.escape(pending.id)+'"] textarea':
      key==='education'?'[data-bind="ep:school"]':'';
    openResume(draft);}});
  observeSections();
  if(page==='templates' || root.querySelector('.paper-deck')){
    paintTemplates();
  }
  if(page==='wizard'){updateReviewCount();guidePreview();}
  if(page==='library'&&root.querySelector('.material-detail')&&data.library.length)inspectMaterial();
  watchDraftList();
  if(page==='home'&&!extensions){
    const link=root.querySelector('.version-empty a');
    if(link){link.href='#create';link.textContent='选择创建方式';}
  }
  if (page==='editor') {
    paintSaveState();
    setupEntryOrder(root.querySelector('.editing'),folded);
    setCompactPane(compactPane);
    root.querySelector('#editor-preview').dataset.owner=activeId;
    if(previousPanel===panel)root.querySelector('.editing').scrollTop=previousScroll;
    const nav=root.querySelector('.module-nav');
    installDivider(nav.parentElement);
    const selected=nav.querySelector('[aria-current=true]');
    nav.scrollLeft=selected.getBoundingClientRect().left-nav.getBoundingClientRect().left-16;
    if(selected.getBoundingClientRect().bottom>nav.getBoundingClientRect().bottom)
      nav.scrollTop+=selected.getBoundingClientRect().bottom-nav.getBoundingClientRect().bottom+10;
    [...expanded,'shape-'+openShape].forEach(id=>{const el=document.getElementById(id);if(el)el.open=true;});
    refreshPreview();
  }
}
let splitRatio=.43;
try{
  const saved=Number(sessionStorage.getItem('editor-split'));
  if(saved>0&&saved<1)splitRatio=saved;
}catch{}
function installDivider(grid){
  const handle=document.createElement('div');
  handle.className='split-handle';
  handle.tabIndex=0;
  handle.setAttribute('role','separator');
  handle.setAttribute('aria-orientation','vertical');
  handle.setAttribute('aria-label','调整编辑区宽度');
  handle.title='拖动或按左右方向键调整宽度，双击恢复默认';
  grid.querySelector('.preview-panel').before(handle);
  const form=grid.querySelector('.editing');
  function size(ratio,remember=false){
    if(!handle.offsetWidth)return;
    const space=grid.clientWidth-grid.querySelector('.module-nav').offsetWidth-handle.offsetWidth;
    const min=Math.min(350,space-390),max=Math.max(min,space-430);
    const width=Math.round(Math.min(max,Math.max(min,space*ratio)));
    grid.style.setProperty('--edit-width',width+'px');
    handle.setAttribute('aria-valuemin',min);
    handle.setAttribute('aria-valuemax',max);
    handle.setAttribute('aria-valuenow',width);
    handle.setAttribute('aria-valuetext',width+' 像素');
    if(remember){
      splitRatio=width/space;
      try{sessionStorage.setItem('editor-split',String(splitRatio));}catch{}
      refreshPreview(true);
    }
  }
  grid.resizeSplit=()=>size(splitRatio);
  grid.resizeSplit();
  handle.onpointerdown=e=>{
    if(e.button!==0)return;
    handle.setPointerCapture(e.pointerId);
    handle.focus({preventScroll:true});
  };
  handle.onpointermove=e=>{
    if(!handle.hasPointerCapture(e.pointerId))return;
    const bounds=grid.getBoundingClientRect();
    const left=form.getBoundingClientRect().left;
    size((e.clientX-left-handle.offsetWidth/2)/(bounds.right-left-handle.offsetWidth-1),true);
  };
  handle.ondblclick=()=>size(.43,true);
  handle.onkeydown=e=>{
    if(!['ArrowLeft','ArrowRight','Enter','Home','End'].includes(e.key))return;
    e.preventDefault();
    const space=grid.clientWidth-grid.querySelector('.module-nav').offsetWidth-handle.offsetWidth;
    const defaults={Enter:.43,Home:0,End:1};
    size(defaults[e.key]??(form.offsetWidth+(e.key==='ArrowRight'?24:-24))/space,true);
  };
}
function markSelection(){
  const el=document.activeElement;
  const selected=el.closest('.editing [data-entry]')?.dataset.entry;
  const preview=root.querySelector('#editor-preview');
  if(!preview)return;
  const focus=el.closest('.editing [data-bind]')&&el.dataset.bind!=='draft:name';
  let target;
  for(const block of preview.querySelectorAll('[data-section]')){
    const match=focus&&block.dataset.section===panel&&(panel==='profile'||selected===block.dataset.entry);
    block.classList.toggle('selected-entry',Boolean(match));
    if(match&&!target)target=block;
  }
  if(target&&preview.clientHeight&&(target.dataset.entry||panel)!==preview.dataset.following){
    preview.dataset.following=target.dataset.entry||panel;
    const rect=target.getBoundingClientRect(),bounds=preview.getBoundingClientRect();
    if(rect.bottom<bounds.top+24||rect.top>bounds.bottom-24)preview.scrollTop+=rect.top-bounds.top-20;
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
    for(const block of container.querySelectorAll('[data-section]')){
      block.tabIndex=0;
      block.setAttribute('role','button');
      block.setAttribute('aria-label','编辑'+view.panels[block.dataset.section]+' '+block.textContent.trim().slice(0,40));
    }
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
    if(container.dataset.count&&Number(container.dataset.count)!==result.count)notify('简历页数已变为 '+result.count+' 页');
    container.dataset.count=result.count;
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
  hideHint();
  notice.hidden=true;
  const replacing=dialog.open;
  if (!dialog.open) modalFocus=document.activeElement;
  dialog.className=wide?'wide':'';
  dialog.innerHTML=`<div class="dialog-head"><h2 id="dialog-title">${title}</h2><button type="button" class="icon-button" aria-label="关闭" data-action="close">${icon('close')}</button></div><div class="dialog-content">${content}</div>`;
  if (!dialog.open) dialog.showModal();
  decorate(dialog);
  dialog.scrollTop=0;
  if(replacing)reveal(dialog.querySelector('.dialog-content'));
  const field=dialog.querySelector('input:not([type=file]),textarea');
  (field || dialog.querySelector('.icon-button')).focus({preventScroll:true});
}
function closeDialog() {if (dialog.open) dialog.close();}
dialog.addEventListener('close',()=>{if(!dialog.open)comparison=null;});
dialog.addEventListener('close',()=>{if (!dialog.open && modalFocus?.isConnected) modalFocus.focus();});
function openResume(resume) {closeDialog(); navigate('editor/'+resume.id);}
function addResume(resume) {
  model.naming(resume,data.drafts);
  data.drafts.unshift(resume);save();openResume(resume);
}
onInterviewAccepted((draft,source)=>{
  if(source){
    if(source!==current()||page!=='editor')return;
    edit(r=>{
      const history=[model.snapshot(r,'AI 整稿修改前'),...r.history];
      Object.assign(r,model.editState(draft),{history});
    });
    notify('修改已应用，可撤销。');
  }else{
    draft.name=draft.profile.target?draft.profile.target+'版':'对话初稿';
    addResume(draft);
  }
});
function applyTemplate(resume, template) {resume.template=template.id; resume.style={...template};}
function recordEdit(r,rename=false) {
  redo.delete(r.id);
  const redoButton=root.querySelector('[data-action=redo]');
  if(redoButton)redoButton.disabled=true;
  const items=undo.get(r.id) || [];
  items.push(model.editState(r,rename));
  undo.set(r.id,items.slice(-35));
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
function foldEntry(group,fold){
  group.classList.toggle('folded',fold);
  group.classList.toggle('unfolding',!fold);
  group.querySelector('[data-action=fold-entry]').setAttribute('aria-expanded',String(!fold));
  if(fold){
    const item=model.sectionItems(current(),panel==='profile'?'contacts':panel).find(v=>v.id===group.dataset.entry);
    group.querySelector('.entry-heading small').textContent=[item.title,item.role,item.date].filter(Boolean).join(' · ')||'尚未填写';
  }
}
function setupEntryOrder(editor,folded){
  for(const group of editor.querySelectorAll('[data-entry]')){
    if(folded.has(group.dataset.entry))foldEntry(group,true);
  }
  let source;
  const clear=()=>editor.querySelectorAll('.drag-before,.drag-after').forEach(el=>el.classList.remove('drag-before','drag-after'));
  editor.ondragstart=event=>{
    if(!event.target.matches('.entry-grip'))return;
    source=event.target.closest('[data-entry]');
    event.dataTransfer.effectAllowed='move';
    event.dataTransfer.setData('text/plain',source.dataset.entry);
  };
  editor.ondragover=event=>{
    if(!source)return;
    event.preventDefault();
    const target=event.target.closest('[data-entry]');
    clear();
    if(target&&target!==source)target.classList.add(source.compareDocumentPosition(target)&Node.DOCUMENT_POSITION_FOLLOWING?'drag-after':'drag-before');
  };
  editor.ondragend=()=>{clear();source=null;};
  editor.ondrop=event=>{
    if(!source)return;
    event.preventDefault();
    const target=event.target.closest('[data-entry]');
    clear();
    if(!target||target===source)return;
    const rows=[...editor.querySelectorAll('[data-entry]')];
    const from=rows.indexOf(source),to=rows.indexOf(target);
    const key=panel==='profile'?'contacts':panel;
    const id=source.dataset.entry;
    edit(r=>{
      const items=model.sectionItems(r,key);
      items.splice(to,0,items.splice(from,1)[0]);
    });
    root.querySelector('.editing [data-entry="'+CSS.escape(id)+'"] [data-action=fold-entry]')?.focus();
  };
}
function moveEditorRow(kind,id,direction){
  const selector='[data-action="'+kind+'-up"]';
  const positions=new Map([...root.querySelectorAll(selector)].map(control=>
    [control.dataset.id,control.closest('.module-row,.editor-group').getBoundingClientRect().top]));
  edit(resume=>{
    if(kind==='entry')reorder(resume.entries,resume.entries.findIndex(entry=>entry.id===id),direction);
    else if(kind==='row'){
      const items=resume.rows[panel==='profile'?'contacts':panel];
      reorder(items,items.findIndex(item=>item.id===id),direction);
    }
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
let proofFrame;
function guidePreview(){
  cancelAnimationFrame(proofFrame);
  proofFrame=requestAnimationFrame(()=>{
    const box=root.querySelector('#guide-preview');
    if(!box?.clientWidth||!w())return;
    const {profile,entries,review,step}=w();
    const content=entries.filter(e=>e.raw.trim()&&(step!==3||review[e.id]?.choice!=='skip'));
    const empty=!content.length&&!Object.values(profile).some(s=>s.trim());
    if(empty&&step===3){
      box.previousElementSibling.textContent='初稿预览';
      box.textContent='尚未选择要写入简历的经历。';
      return;
    }
    const draft=empty?sampleResume():model.draft('',profile);
    for(const e of content)model.insertMaterial(draft,e,model.destination(e),{text:step===3?review[e.id]?.text:undefined});
    const layout=paginate(draft);
    box.previousElementSibling.textContent=(empty?'示例简历':'初稿预览')+' · '+layout.count+' 页';
    const top=box.scrollTop;
    showPages(box,layout);
    box.scrollTop=top;
  });
}
function inspectMaterial(id){
  const visible=view.matchingItems(data.library,libraryFilter,data.drafts);
  const item=visible.find(e=>e.id===id)||visible[0];
  const detail=root.querySelector('.material-detail');
  detail.hidden=!item;
  detail.scrollTop=0;
  const target=data.drafts.find(d=>!d.archived&&d.id===libraryFilter.target)||workingDraft();
  detail.innerHTML=item?view.materialDetail(item,data.drafts,'course',target?.id):'';
  updateMaterialAction();
  root.querySelectorAll('[data-action=inspect-material]').forEach(el=>el.setAttribute('aria-pressed',String(el.dataset.id===item?.id)));
}
function updateMaterialAction(){
  const select=root.querySelector('[data-bind=material-draft]');
  const button=root.querySelector('.material-detail [data-action=use-material]');
  if(!select||!button)return;
  const draft=data.drafts.find(d=>d.id===select.value);
  const linked=model.materialItems(draft,button.dataset.id)[0];
  const section=root.querySelector('[data-bind=material-section]');
  if(section){
    section.disabled=!!linked;
    section.closest('label').hidden=!!linked;
    section.value=linked?.key||model.destination(data.library.find(e=>e.id===button.dataset.id));
  }
  button.querySelector('span').textContent=linked?'查看稿中内容':'加入所选简历';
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
    processed.push({entry,text,confirmed:!review||review.choice!=='pending'&&!!review.text.trim()});
  }
  for (const entry of entries) {
    if (!entry.detached && !data.library.some(item=>item.id===entry.id)) data.library.unshift({...entry,updated:model.now()});
  }
  const resume=model.draft(w().profile.target.trim()?w().profile.target.trim()+'版':'通用实习简历',w().profile);
  for(const {entry,text,confirmed} of processed)model.insertMaterial(resume,entry,model.destination(entry),{text,confirmed});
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
const sheetObserver=new ResizeObserver(entries=>{
  for(const entry of entries){
    entry.target.style.setProperty('--sheet-scale',String(entry.contentRect.width/794));
  }
});
// Paginate visible thumbnails only. Reuse the first page when switching selection.
const thumbnails=new WeakMap();
const cardObserver=new IntersectionObserver(entries=>{
  for(const {target,isIntersecting} of entries){
    if(!isIntersecting||!target.isConnected)continue;
    cardObserver.unobserve(target);
    const draft=data.drafts.find(r=>r.id===target.closest('[data-id]').dataset.id);
    if(!draft||!hasPreviewContent(draft))continue;
    try{
      let cached=thumbnails.get(draft);
      if(!cached||cached.updated!==draft.updated){
        cached={updated:draft.updated,page:paginate(draft).pages.firstElementChild};
        thumbnails.set(draft,cached);
      }
      target.replaceChildren(cached.page.cloneNode(true));
    }catch{/* Keep the document icon if a thumbnail cannot be rendered. */}
  }
});
function watchDraftList(){
  cardObserver.disconnect();
  root.querySelectorAll('.record-thumb').forEach(t=>cardObserver.observe(t));
}
function sampleResume(){
  const sample=model.draft('示例',{...model.emptyProfile(),name:'林知夏',school:'示例大学',major:'数字媒体设计',grade:'2023.09 – 2027.06',degree:'本科',gpa:'3.8 / 4.0',rank:'5 / 96',courses:'交互设计、用户研究、信息可视化',target:'产品设计实习生',contact:'contact@example.com',links:'portfolio.example.com'},[
    {title:'校设计协会 · 视觉设计组',text:'参与招新活动的视觉设计，整理报名流程，为社团制作招新海报、报名指南和现场指引。'},
  ]);
  sample.rows.internship.push({...model.row('internship'),title:'校园服务中心',role:'产品设计助理',date:'2026.03 – 2026.06',text:'按办理地点和截止时间重排入学清单，用 Figma 制作手机端原型，邀请新生试用。'});
  sample.rows.projects.push({...model.row('projects'),title:'校园二手交易小程序',role:'交互设计',date:'2025.09 – 2025.12',text:'整理访谈记录，梳理闲置物品发布流程。设计商品详情页与交易页面，完成交互原型。'});
  sample.rows.awards.push({...model.row('awards'),title:'校级优秀学生一等奖学金',date:'2025.10'});
  sample.rows.skills.push({...model.row('skills'),title:'原型与视觉设计',text:'使用 Figma 搭建组件库，使用 Illustrator 制作活动视觉素材。'});
  sample.summary='关注校园公共服务与日常使用体验，习惯通过访谈和原型测试发现问题。希望在产品设计岗位参与从需求梳理到交互验证的过程。';
  return sample;
}
function layoutFor(source,template){
  const useSample=!source || !hasPreviewContent(source);
  const cacheable=useSample && model.templates.includes(template);
  const cached=cacheable&&samplePages.get(template.id);
  if(cached)return {...cached,pages:cached.pages.cloneNode(true)};
  const resume=useSample?sampleResume():model.snapshot(source).content;
  applyTemplate(resume,template);
  const result=paginate(resume);
  if(cacheable)samplePages.set(template.id,{...result,pages:result.pages.cloneNode(true)});
  return result;
}
function paintTemplates(){
  const templates=page==='templates'?gallery():model.templates.slice(0,3);
  const source=selectedDraft();
  const stacks=[];
  root.querySelectorAll('.template-sheet').forEach((sheet,index)=>{
    const template=templates[index];
    if(page==='create'&&index>0&&!samplePages.has(template.id)){
      const idle=window.requestIdleCallback||((callback)=>setTimeout(callback,0));
      idle(()=>{
        if(!sheet.isConnected)return;
        sheet.replaceChildren(layoutFor(null,template).pages.firstElementChild);
        sheetObserver.observe(sheet);
      },{timeout:200});
      return;
    }
    const card=sheet.closest('.template-card');
    let layout;
    try{
      layout=layoutFor(source,template);
      if(card){card.dataset.action='template-preview';card.classList.remove('preview-error');}
    }catch(e){
      if(!card)throw e;
      card.classList.add('preview-error');
      card.dataset.action='template-retry';
      sheet.replaceChildren();
      card.querySelector('.sheet-count').textContent='预览失败，点击重试';
      return;
    }
    if(page==='templates')stacks.push({sheet,pages:[...layout.pages.children]});
    sheet.replaceChildren(layout.pages.firstElementChild);
    const count=sheet.closest('.template-card')?.querySelector('.sheet-count');
    if(count)count.textContent=layout.count+' 页';
    if(card&&page==='templates'){
      card.querySelector('.fit-note')?.remove();
      if(source&&hasPreviewContent(source)){
        const hint=document.createElement('small');
        hint.className='fit-note';
        const warning=layout.warnings.length?layout.warnings.length+' 项排版提醒':
          layout.count>1&&layout.lastFill<.3?'末页内容较少':'';
        hint.dataset.warning=warning;
        hint.textContent=[template.layout==='columns'?'双栏':'单栏','末页正文占高约 '+Math.round(layout.lastFill*100)+'%',warning].filter(Boolean).join(' · ');
        if(warning)hint.classList.add('attention');
        card.append(hint);
      }
    }
    sheetObserver.observe(sheet);
  });
  const bar=root.querySelector('.compare-pages');
  if(bar){
    root.querySelector('.shared-fit')?.remove();
    const cards=[...root.querySelectorAll('.template-card')];
    for(const card of cards){
      card.querySelector('.applied-label')?.remove();
      if(source?.template===card.dataset.id)card.querySelector('.sheet-count').insertAdjacentHTML('afterend','<span class="applied-label">当前模板</span>');
    }
    const hints=cards.map(c=>c.querySelector('.fit-note'));
    const common=hints[0]?.dataset.warning;
    if(hints.length>1&&common==='末页内容较少'&&hints.every(h=>h?.dataset.warning===common)){
      const message=document.createElement('small');
      message.className='fit-note shared-fit attention';
      message.textContent='这些版式的末页内容都较少，可切到末页对比。';
      root.querySelector('.template-grid').before(message);
      for(const h of hints){
        h.textContent=h.textContent.split(' · ').slice(0,2).join(' · ');
        h.classList.remove('attention');
      }
    }else if(hints.length>1&&hints[0]&&hints.every(h=>h?.textContent===hints[0].textContent)){
      const message=hints[0];
      hints.forEach(h=>h.remove());
      message.classList.add('shared-fit');
      message.textContent='全部版式 · '+message.textContent;
      root.querySelector('.template-grid').before(message);
    }
  }
  if(!bar)return;
  const count=Math.max(0,...stacks.map(s=>s.pages.length));
  bar.hidden=count<2;
  bar.replaceChildren();
  bar.onclick=null;
  if(bar.hidden)return;
  bar.innerHTML='<button type="button" class="button outline" disabled>上一页</button><output aria-live="polite"></output><button type="button" class="button outline">下一页</button>';
  const [prev,next]=bar.querySelectorAll('button');
  let index=0;
  const update=()=>{
    prev.disabled=index===0;
    next.disabled=index===count-1;
    bar.querySelector('output').textContent='对照第 '+(index+1)+' 页，共 '+count+' 页';
    for(const {sheet,pages} of stacks){
      sheet.classList.toggle('past-end',!pages[index]);
      sheet.replaceChildren(pages[index]||'此版式共 '+pages.length+' 页');
    }
  };
  bar.onclick=e=>{
    if(e.target!==prev&&e.target!==next)return;
    index+=e.target===next?1:-1;
    update();
    reveal(root.querySelector('.template-grid'));
  };
  update();
}
function updateFavorite(){
  const el=dialog.querySelector('[data-action=favorite]');
  if(!el)return;
  const saved=favorites().includes(pendingTemplate.id);
  el.textContent=saved?'取消收藏':'收藏模板';
  el.setAttribute('aria-pressed',String(saved));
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
function compareLayouts(){
  const source=selectedDraft(),choices=allTemplates();
  const primary=choices.find(t=>t.id===source?.template)||gallery()[0]||choices[0];
  const alternate=gallery().find(t=>t.id!==primary.id)||choices.find(t=>t.id!==primary.id);
  const options=choices.map(t=>`<option value="${esc(t.id)}">${esc(t.name)}</option>`).join('');
  const caption=source&&hasPreviewContent(source)?source.name||'未命名简历':'示例简历';
  openDialog('并排比较版式 · '+esc(caption),`<div class="layout-pair">
    <div class="pair-tools">${['左','右'].map(side=>`<label>${side}侧模板<select aria-label="${side}侧模板">${options}</select><span></span></label>`).join('')}</div>
    <div class="pair-pages" tabindex="0" aria-label="同步滚动两份预览"><div></div><div></div></div>
    <div class="pair-tools">${['左','右'].map(side=>`<button class="button outline">预览${side}侧模板 ${icon('arrow',16)}</button>`).join('')}</div></div>`,true);
  const selects=[...dialog.querySelectorAll('.pair-tools select')];
  const pages=dialog.querySelector('.pair-pages');
  pages.redraw=()=>{
    const top=pages.scrollTop;
    draw();
    pages.scrollTop=top;
  };
  const buttons=dialog.querySelectorAll('.pair-tools button');
  selects[0].value=primary.id;selects[1].value=alternate.id;
  function draw(){
    pages.scrollTop=0;
    selects.forEach((el,i)=>{
      const template=choices.find(t=>t.id===el.value);
      for(const option of el.options)option.disabled=option.value===selects[1-i].value;
      const pane=pages.children[i];
      try{
        const layout=layoutFor(source,template);
        showPages(pane,layout);
        el.nextElementSibling.textContent=layout.count+' 页';
        buttons[i].disabled=false;
        buttons[i].onclick=()=>showTemplate(template);
      }catch{
        pane.textContent='无法预览，请切换模板。';
        el.nextElementSibling.textContent='';buttons[i].disabled=true;
      }
    });
  }
  for(const el of selects)el.onchange=draw;
  draw();
}
function showTemplate(template, imported=false) {
  pendingTemplate=template;
  const source=selectedDraft();
  comparison={source,expanded:false,layout:layoutFor(source,template)};
  const title=source && !hasPreviewContent(source)?'空稿预览 · 仅应用版式，不写入示例内容':source?'试排 · '+esc(source.name || '未命名简历'):imported?esc(template.name):'模板预览';
  openDialog(title,`${view.templateToolbar(allTemplates(),template.id,imported,favorites().includes(template.id))}
    <p id="compare-warning" class="warning" hidden></p>
    <div id="template-preview" class="preview-scroll dialog-preview" tabindex="0" aria-label="简历预览"></div>
    <div class="dialog-actions">${imported?button('添加到模板中心','confirm-import',{kind:'primary'}):''}
    ${source && !imported?button('应用到此稿','apply-template',{kind:'outline'})+button('另存为副本','copy-template',{kind:'primary',symbol:'copy'}):button('用此模板新建','new-template',{kind:imported?'outline':'primary'})}</div>`,true);
  drawComparison();
}
function versionOwner(){
  if(page!=='home')return current();
  const id=root.querySelector('.version-detail')?.dataset.id;
  return data.drafts.find(r=>r.id===id);
}
function showHistory() {
  const r=versionOwner();
  if(!r||r.archived)return;
  const form=`<h3>${esc(r.name||'未命名简历')}</h3><p>保存当前稿的内容、版式与图形。恢复旧稿时会自动保存恢复前的稿件。</p>
    ${input('修改备注（可选）','history-note','',{placeholder:'例如 根据老师建议补充个人分工',max:300})}
    ${button('保存当前版本','save-version',{kind:'primary',symbol:'plus'})}
  `;
  if(page==='home')return openDialog('保存版本',form);
  openDialog('版本记录',form+`<div class="history-list"><h3>历史版本（${r.history.length}）</h3>
    ${r.history.length?r.history.map(v=>`<div class="record"><div class="grow"><time datetime="${esc(v.at)}">${model.dateLabel(v.at)}</time>
      <strong>${esc(v.note || v.content.name || '未命名简历')}</strong>
      <small>${esc(v.content.profile.target || '通用实习')} · ${esc(v.content.style.name)} · ${model.materialItems(v.content).length} 条记录</small></div>
      ${button('查看','view-version',{id:v.id,kind:'outline'})}</div>`).join(''):'<p class="muted">保存后，可在这里对照旧稿和恢复内容。</p>'}</div>`);
}
function showDownload(reset=true) {
  if (reset) {
    downloadZoom=1;
    const resume=model.copy(current());
    const layout=paginate(resume);
    const name=(resume.name.trim()||'未命名简历').replace(/[<>:"/\\|?*\x00-\x1f]/g,'_').replace(/[ .]+$/,'') || '简历';
    const issues=model.deliveryChecks(resume,layout);
    const blocking=issues.filter(i=>i.required).map(i=>i.message);
    downloadState={layout,snapshot:resume,name:name+'.pdf',blocking,issues};
  }
  const {layout,name,blocking,issues}=downloadState;
  const checklist=issues.map(({message,key,action,required})=>`<li><span>${required?'需处理':'建议'}　${esc(message)}</span>${button(action,'fix',{id:key,kind:'text'})}</li>`).join('');
  openDialog('检查与下载',`<div class="section-head"><div><strong>${esc(name)}</strong><p>${layout.count} 页</p></div><div class="actions">${button('缩小','download-zoom-out',{kind:'text'})}<output id="download-scale">${Math.round(downloadZoom*100)}%</output>${button('放大','download-zoom-in',{kind:'text'})}</div></div>
    ${issues.length?`<details class="delivery" open><summary>投递检查 · ${blocking.length} 项需处理，${issues.length-blocking.length} 项建议</summary><ul>${checklist}</ul></details>`:'<p class="delivery">投递检查完成，未发现缺失项或排版问题。</p>'}
    <p class="export-note">PDF 保留当前分页和图形。${extensions?'Word 为可编辑文字版，分页可能变化，不包含自由图形和图片。':''}打印使用系统设置。</p>
    <div id="download-preview"  class="preview-scroll dialog-preview"></div>
    <div class="dialog-actions">${button('返回编辑','close',{kind:'outline'})}${button('打印或另存 PDF','print',{kind:'outline',disabled:Boolean(blocking.length)})}${button('下载 PDF','export',{kind:'primary',symbol:'download'})}</div>`,true);
  extensions?.attachWord(dialog,downloadState.snapshot,blocking,notify);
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
  const control=dialog.querySelector('[data-action=export]');
  if(!control)return;
  control.disabled=exporting || Boolean(downloadState.blocking.length);
  control.setAttribute('aria-busy',String(exporting));
  control.querySelector('span').textContent=exporting?'正在生成 PDF':'下载 PDF';
}
async function exportPdf() {
  const state=downloadState;
  if (exporting || state.blocking.length) return;
  exporting=true;
  updateExportControl();
  dialog.querySelector('.dialog-feedback')?.remove();
  let failed=false;
  try {
    const response=await fetch('/pdf',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({pages:state.layout.pages.outerHTML})});
    if(!response.ok)throw Error(String(response.status));
    downloadBlob(await response.blob(),state.name);
    if(dialog.open && dialog.querySelector('#download-preview') && state===downloadState){
      const feedback=document.createElement('p');
      feedback.className='dialog-feedback export-result';
      feedback.setAttribute('role','status');
      feedback.textContent='已生成 '+state.name;
      dialog.querySelector('.dialog-actions').before(feedback);
    }else if(!dialog.open)notify('PDF 已生成。');
  } catch(e){failed=e.message||'unknown';}
  finally {
    exporting=false;
    updateExportControl();
    if(failed)notify(({'429':'另一份 PDF 正在生成，请稍后再试。','400':'当前内容无法排版，请检查简历中的图片与文字。','413':'排版文件过大，请缩小图片后再试。','503':'无法启动打印浏览器，请改用打印或另存 PDF。'})[failed]||'PDF 下载失败。可重试，或选择“打印或另存 PDF”。',true);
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
function showLibraryForm(item) {
  libraryDraft=model.copy(item);
  const linked=data.drafts.filter(r=>model.materialItems(r,item.id).length);
  openDialog(item.raw?'编辑经历资料':'添加经历',`${view.experienceFields(libraryDraft,'l:',true)}<p class="similar-note" role="status" hidden></p>${linked.length?`<h3>关联简历 (${linked.length})</h3>
    <p>只同步勾选的简历。同步前自动保留版本，更新后需要重新核对。已归档稿件不参与同步。</p>
    <div class="sync-impact">${linked.map(r=>`<section>${model.materialItems(r,item.id).map(({key,item:e})=>`
      <div class="sync-item"><label class="trash-line"><input type="checkbox" value="${esc(r.id)}" data-link="${esc(e.id)}" name="update-resume" ${r.archived?'disabled':''}><strong>${esc(r.name||'未命名简历')} · ${model.sections[key]} · 第 ${model.sectionItems(r,key).indexOf(e)+1} 段${r.archived?'（已归档）':''}</strong></label><div data-impact></div></div>`).join('')}</section>`).join('')}</div>`:''}
    <div class="dialog-actions">${button('保存资料','library-save',{kind:'primary'})}</div>`);
  updateImpact();
}
function updateImpact(){
  const note=dialog.querySelector('.similar-note');
  if(note){
    const similar=model.similarMaterials(libraryDraft,data.library);
    note.hidden=!similar.length;
    note.textContent=similar.length?'资料库中可能有相似经历　'+similar.map(e=>e.title||e.raw.slice(0,28)).join('、')+'。仍可单独保存。':'';
  }
  if(!dialog.querySelector('.sync-impact'))return;

  for(const box of dialog.querySelectorAll('[name=update-resume]')){
    const draft=data.drafts.find(d=>d.id===box.value);
    const match=model.materialItems(draft,libraryDraft.id).find(({item})=>item.id===box.dataset.link);
    if(!match)continue;
    const linked=[match.item],next=model.makeMaterial(libraryDraft,match.key,{previous:match.item});
    const changed=linked.some(e=>e.title!==next.title||e.text!==next.text||e.raw!==next.raw||e.role!==next.role||e.date!==next.date);
    box.disabled=!!draft.archived||!changed;
    if(box.disabled)box.checked=false;
    const area=box.closest('.sync-item').querySelector('[data-impact]');
    area.innerHTML=changed?linked.map(e=>`<div class="sync-pair"><div>稿中内容<p>${esc([e.title,e.role,e.date].filter(Boolean).join(" · "))}<br>${esc(e.text)}</p></div><div>更新后<p>${esc([next.title,next.role,next.date].filter(Boolean).join(" · "))}<br>${esc(next.text)}</p></div></div>`).join(''):'<small>与资料一致</small>';
  }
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
  stack.push(model.editState(r,Object.hasOwn(next,'name')));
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

function askDelete(collection,id){
  const item=data[collection].find(row=>row.id===id);
  if(!item)return;
  const draft=collection==='drafts';
  const name=draft?(item.name.trim() || '未命名简历'):(item.title.trim() || model.types[item.type]);
  const count=draft?item.history.length:data.drafts.filter(r=>model.materialItems(r,id).length).length;
  const impact=draft
    ? '此简历'+(count?'及其 '+count+' 个历史版本':'')+'将移入回收站。经历资料和其他简历会保留。'
    : (count?'已有 '+count+' 份简历使用这条经历。':'')+'资料将移入回收站，简历和填写中的副本会保留。';
  openDialog(draft?'删除简历？':'删除经历资料？',`
    <strong class="delete-name">${esc(name)}</strong>
    ${draft?'':'<p class="excerpt">'+esc(item.raw)+'</p>'}
    <p>${impact}可在「我的简历 → 回收站」恢复。</p>
    <div class="dialog-actions">${button('取消','close',{kind:'outline'})}
    ${button('移入回收站','confirm-delete',{id,kind:'delete-confirm'})}</div>`);
  dialog.dataset.collection=collection;
  dialog.querySelector('.dialog-actions [data-action=close]').focus();
}
async function deleteRecord(id){
  const key=dialog.dataset.collection;
  if(!dialog.open || !['drafts','library'].includes(key) || !data[key].some(item=>item.id===id))return;
  const draft=key==='drafts';
  const removed={id:model.uid(),kind:key,at:model.now(),item:data[key].find(item=>item.id===id)};
  const changes={[key]:data[key].filter(item=>item.id!==id),trash:[removed,...(data.trash||[])]};
  if(!draft && data.wizard){
    changes.wizard={...data.wizard,entries:data.wizard.entries.map(e=>e.id===id?{...e,detached:true}:e)};
  }
  closeDialog();
  const originals=Object.fromEntries(Object.keys(changes).map(k=>[k,data[k]]));
  if(session.id)root.inert=true;
  const result=save(changes);
  const saved=session.id?await result:result;
  root.inert=false;
  if(!saved){Object.assign(data,originals);notify('删除未保存，原记录仍保留。',true);return;}
  if(draft){
    discardInterview(originals.drafts.find(r=>r.id===id));
    undo.delete(id);
    redo.delete(id);
    if(activeId===id)activeId='';
    try{sessionStorage.removeItem(editorKey(id));}catch{}
    if(workingId===id)selectWorkingDraft('');
    if(templateSource===id)templateSource='';
    if(!data.drafts.length)Object.assign(filter,{query:'',archived:false});
  }else{
    if(libraryDraft?.id===id)libraryDraft=null;
    if(data.library.length<2)Object.assign(libraryFilter,{type:'',query:'',usage:''});
  }
  render();
  root.querySelector(draft?'.filter-tab[aria-pressed=true],[data-action=blank]':'#library-search,[data-action=library-new]')?.focus({preventScroll:true});
  notify('已移入回收站',false,()=>applyTrash([removed.id],false));
}
async function applyTrash(ids,purge){
  const selected=(data.trash||[]).filter(t=>ids.includes(t.id)&&['drafts','library'].includes(t.kind));
  if(!selected.length||selected.length!==ids.length)return;
  const decisions=new Map([...dialog.querySelectorAll('[data-conflict]')].map(el=>[el.dataset.conflict,el.value]));
  const changes=trashChanges(data,selected,decisions,purge);
  const completed=selected.filter(t=>!changes.trash.includes(t));
  if(!completed.length){notify('已跳过全部冲突，回收站记录保持不变。',true);return;}
  const previous=Object.fromEntries(Object.keys(changes).map(k=>[k,data[k]]));
  root.inert=true;dialog.inert=true;
  let saved;
  try{saved=await save(changes);}finally{root.inert=false;dialog.inert=false;}
  if(!saved){Object.assign(data,previous);notify('操作未保存，原记录仍保留。',true);return;}
  closeDialog();
  const restored=!purge&&changes.drafts?.[0];
  if(restored){
    Object.assign(filter,{query:'',archived:!!restored.archived,selected:restored.id});
    if(!restored.archived)selectWorkingDraft(restored.id);
  }
  if(!purge&&changes.library)Object.assign(libraryFilter,{type:'',query:'',usage:''});
  render();
  notify((purge?'已永久删除 ':'已恢复 ')+completed.length+' 条记录'+(selected.length>completed.length?'，跳过 '+(selected.length-completed.length)+' 条冲突':''));
}
function showTrash(){
  openDialog('回收站',view.trashList(data.trash||[],data));
  const all=dialog.querySelector('[data-all-trash]');
  if(!all)return;
  const boxes=[...dialog.querySelectorAll('[name=trash-item]')];
  const update=()=>{
    const n=boxes.filter(b=>b.checked).length;
    all.checked=n===boxes.length;all.indeterminate=n>0&&!all.checked;
    for(const b of boxes){
      const select=b.closest('.trash-record').querySelector('select');
      if(select)select.disabled=!b.checked;
    }
    dialog.querySelector('[data-picked]').textContent='已选 '+n+' 项';
    dialog.querySelectorAll('[data-action=trash-restore],[data-action=trash-remove]').forEach(b=>b.disabled=!n);
  };
  all.onchange=()=>{boxes.forEach(b=>b.checked=all.checked);update();};
  boxes.forEach(b=>b.onchange=update);update();
}
const pickedTrash=()=>[...dialog.querySelectorAll('[name=trash-item]:checked')].map(b=>b.value);

function archiveDraft(id,archived,undoing=false){
  const r=data.drafts.find(draft=>draft.id===id);
  r.archived=archived;
  if(data.drafts.length===1||!archived)Object.assign(filter,{archived,query:undoing?filter.query:'',selected:id});
  if(!archived)selectWorkingDraft(id);
  if(archived && activeId===id)activeId='';
  if(archived&&workingId===id)selectWorkingDraft('');
  save();
  render();
  if(!saveError)notify(archived?'简历已归档':'已恢复到全部简历',false,
    undoing?null:()=>archiveDraft(id,!archived,true));
  root.querySelector('.filter-tab[aria-pressed=true]')?.focus({preventScroll:true});
}

function focusPanel(key,selector){
  compactPane='edit';
  panel=key;
  render();
  const field=root.querySelector(selector) || root.querySelector('.editing input,.editing textarea,.editing button');
  const group=field?.closest('.folded');
  if(group)foldEntry(group,false);
  field?.focus({preventScroll:true});
  field?.scrollIntoView({block:'nearest',behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});
}

let pendingExperience='';
function startWizard(type){
  if(type&&w()){
    const current=w();
    const entry=current.entries.find(e=>!e.source&&!e.detached&&!current.review[e.id]&&
      ![e.title,e.raw,e.role,e.tools,e.outcome].some(Boolean));
    if(entry)entry.type=type;
    else current.entries.push(model.experience(type));
    current.step=1;
    pendingExperience=(entry||current.entries.at(-1)).id;
  }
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
  'template-retry'(){paintTemplates();},
  'expand-sample'(){actions['template-preview'](root.querySelector('.deck-page[data-slot=center]').dataset.id);},
  'draft-delete'(id){askDelete('drafts',id);},
  'library-delete'(id){askDelete('library',id);},
  'confirm-delete':deleteRecord,
  trash:showTrash,
  'trash-restore'(){return applyTrash(pickedTrash(),false);},
  'trash-remove'(){
    const ids=pickedTrash();
    if(!ids.length)return;
    openDialog('永久删除所选记录？',`<p>将删除 ${ids.length} 条记录及其历史版本，无法撤销。</p>
      <div class="dialog-actions">${button('取消','trash',{kind:'outline'})}<button class="button delete-confirm" data-purge>永久删除</button></div>`);
    dialog.querySelector('[data-purge]').onclick=()=>applyTrash(ids,true);
    dialog.querySelector('[data-action=trash]').focus();
  },
  'sample-source'(){selectSample(null);},
  'sample-layout'(id){selectSample(id);},
  async 'retry-save'(){
    try{
      const saved=session.id?await retryPersist(data,showSaveError):save();
      if(saved){showSaveError('');notify('修改已保存');}
    }catch(e){showSaveError(e.message);}
  },
  'reload-save'(){
    if(!confirm('先下载本页备份并载入最新版本？未保存的修改只能从备份中恢复。'))return;
    actions.backup();
    showSaveError('');
    location.reload();
  },
  backup(){
    downloadBlob(backupBlob(data),'简历工坊资料备份.json');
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
    list.innerHTML=view.draftRows(data.drafts,filter);
    watchDraftList();
    reveal(list);
  },
  'reset-library'(){
    Object.assign(libraryFilter,{type:'',query:'',usage:''});
    render();
    root.querySelector('#library-search')?.focus();
  },
  'library-type'(id){
    if(libraryFilter.type===id)return;
    libraryFilter.type=id || '';
    root.querySelectorAll('[data-action=library-type]').forEach(button=>{
      button.setAttribute('aria-pressed',String(button.dataset.id===libraryFilter.type));
    });
    root.querySelector('#library-list').innerHTML=view.libraryRows(data.library,data.drafts,libraryFilter);
    inspectMaterial();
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
    if(model.pendingEntries(current()).some(e=>e.key===id))focusPanel(id,'[data-action=entry-confirm]');
    else if(id==='entries')focusPanel(id,'[data-action="entry-confirm"],.editing [data-action=entry-add]');
    else if(id==='shapes')focusPanel(id,'.shape-detail summary');
    else if(id==='education')focusPanel(id,'[data-bind="ep:school"]');
    else if(['projects','skills','internship'].includes(id))focusPanel(id,'.editing textarea,.editing [data-action=row-add]');
    else if(id==='layout')focusPanel(id,'.editing select');
    else focusPanel('profile','[data-bind="ep:'+id+'"]');
  },
  'resume-step'(id){
    if(w()&&Number(id)<w().step){w().step=Number(id);startWizard();}
  },
  start(){startWizard();},
  'start-type'(id){startWizard(id);},
  blank(){addResume(model.draft());},
  open(id){openResume(data.drafts.find(r=>r.id===id));},
  'preview-recent'(id){
    const draft=data.drafts.find(item=>item.id===id);
    openDialog(esc(draft.name.trim() || '未命名简历'),`<div id="recent-preview" class="preview-scroll dialog-preview"></div>
      <div class="dialog-actions">${draft.archived?button('关闭','close'):button('在工作台编辑','open',{id,kind:'primary'})}</div>`,true);
    showPages(dialog.querySelector('#recent-preview'),paginate(draft));
  },
  'group-drafts'(){
    filter.group=!filter.group;
    render();root.querySelector('[data-action=group-drafts]')?.focus();
  },
  'select-version'(id){
    if(!filter.archived)selectWorkingDraft(id);
    filter.selected=id;
    const list=root.querySelector('#draft-list');
    list.innerHTML=view.draftRows(data.drafts,filter);
    watchDraftList();
    list.querySelector('[aria-pressed=true]')?.focus({preventScroll:true});
  },
  rename(id){
    const r=data.drafts.find(d=>d.id===id);
    openDialog('重命名简历',input('简历名称','rename-value',r.name)+button('保存名称','rename-confirm',{id,kind:'primary'}));
  },
  'rename-confirm'(id){
    const field=dialog.querySelector('[data-bind=rename-value]');
    if(!field.value.trim()){field.value='';field.required=true;field.reportValidity();return;}
    const r=data.drafts.find(d=>d.id===id);
    for(const stack of [undo,redo])stack.set(id,(stack.get(id)||[]).filter(x=>!Object.hasOwn(x,'name')));
    r.name=field.value.trim();r.updated=model.now();filter.selected=id;filter.query='';
    save();closeDialog();render();
  },
  copy(id){
    const r=data.drafts.find(item=>item.id===id);
    openDialog('复制简历',`${input('副本名称','copy-name',model.uniqueName(r.name+'（副本）',data.drafts))}${button('创建副本','copy-confirm',{id,kind:'primary'})}`);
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
    guidePreview();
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
          field.setAttribute('aria-describedby','entry-error');
          root.querySelector('#entry-error')?.remove();
          field.insertAdjacentHTML('afterend','<small id="entry-error" class="field-error">请写下你负责的工作，再继续。</small>');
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
  'inspect-example'(type){
    const detail=root.querySelector('.material-detail');
    detail.innerHTML=view.materialDetail(null,[],type);
    detail.querySelector('[aria-pressed=true]').focus({preventScroll:true});
    reveal(detail);
  },
  'inspect-material'(id){
    inspectMaterial(id);
    const detail=root.querySelector('.material-detail');
    reveal(detail);
    if(matchMedia('(max-width:900px)').matches)detail.scrollIntoView({block:'nearest'});
  },
  'use-material'(id){
    const item=data.library.find(e=>e.id===id);
    if(!item)return;
    const selected=root.querySelector('[data-bind=material-draft]')?.value||root.querySelector('.workbench')?.dataset.draft;
    const draft=data.drafts.find(d=>d.id===selected&&!d.archived);
    const target=draft||model.draft(item.title||model.types[item.type]);
    const found=model.materialItems(target,id)[0];
    const key=found?.key||root.querySelector('[data-bind=material-section]')?.value||model.destination(item);
    if(!found&&draft)recordEdit(draft);
    const entry=found?.item||model.insertMaterial(target,item,key);
    if(!found&&draft){draft.updated=model.now();save();}
    requestedPanel=key;
    requestedField='[data-entry="'+CSS.escape(entry.id)+'"] textarea';
    if(draft)openResume(draft);
    else addResume(target);
  },
  'library-new'(type){showLibraryForm(model.experience(type || libraryFilter.type || 'course'));},
  'library-edit'(id){showLibraryForm(data.library.find(e=>e.id===id));},
  async 'library-save'(){
    if (!libraryDraft.raw.trim()) {notify('请填写经历描述。',true);return;}
    const entry={...libraryDraft,updated:model.now()};
    const library=[...data.library];
    const index=library.findIndex(e=>e.id===entry.id);
    if(index<0)library.unshift(entry);else library[index]=entry;
    const selected=[...dialog.querySelectorAll('[name=update-resume]:checked:enabled')];
    const affected=[];
    const drafts=data.drafts.map(r=>{
      const chosen=new Set(selected.filter(el=>el.value===r.id).map(el=>el.dataset.link));
      if(r.archived||!chosen.size)return r;
      affected.push(r);
      const history=[model.snapshot(r,'同步资料前 · '+(entry.title||model.types[entry.type])),...r.history];
      const updated={...r,history,updated:model.now(),rows:{...r.rows}};
      for(const key of Object.keys(model.destinations)){
        const items=model.sectionItems(r,key).map(item=>chosen.has(item.id)&&item.source===entry.id?
          model.makeMaterial(entry,key,{previous:item}):item);
        if(key==='entries')updated.entries=items;
        else updated.rows[key]=items;
      }
      return updated;
    });
    const previous={library:data.library,drafts:data.drafts};
    dialog.inert=true;
    let saved;
    try{saved=await save({library,drafts});}finally{dialog.inert=false;}
    if(!saved){
      Object.assign(data,previous);
      notify('未能保存，关联简历未更新。请检查存储空间或其他窗口的修改。',true);
      return;
    }
    affected.forEach(draft=>recordEdit(draft));
    libraryFilter.query=libraryFilter.usage='';
    if(libraryFilter.type)libraryFilter.type=entry.type;
    closeDialog();render();
    if(affected.length)notify('已同步 '+affected.length+' 份简历，修改前的版本已保留。');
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
    }else{
      const existing=model.materialItems(current(),id)[0]?.item;
      if(existing){
        openDialog('已引用这条经历',`<p>当前稿已包含「${esc(existing.title)}」。独立副本不会接收资料库的同步更新。</p>
        <div class="dialog-actions">${button('添加独立副本','reuse-independent',{id,kind:'outline'})}${button('定位已有经历','locate-entry',{id:existing.id,kind:'primary'})}</div>`);
        return;
      }
      edit(r=>model.insertMaterial(r,item,panel));
    }
    closeDialog();
  },
  'locate-entry'(id){
    const key=model.materialItems(current()).find(x=>x.item.id===id)?.key||panel;
    closeDialog();focusPanel(key,'[data-entry="'+CSS.escape(id)+'"] textarea');
  },
  'reuse-independent'(id){
    edit(r=>model.insertMaterial(r,data.library.find(e=>e.id===id),panel,{independent:true}));
    closeDialog();
  },
  'detach-entry'(id){
    edit(r=>{delete model.sectionItems(r,panel).find(e=>e.id===id).source;});
    notify('已解除关联，内容保留在简历中。可撤销。');
  },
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
  favorite(){
    const id=pendingTemplate.id;
    const next=favorites().filter(v=>v!==id);
    if(next.length===favorites().length)next.push(id);
    save({favorites:next});
    updateFavorite();
    if(page==='templates'&&templateGroup==='favorite')render();
  },
  'import-template':showImport,
  'example-template'(){
    const {name,layout,color,size,leading}=model.templates[0];
    downloadBlob(new Blob([JSON.stringify({schema:1,name,layout,color,size,leading},null,2)],{type:'application/json'}),'简历模板示例.json');
  },
  'compare-layouts':compareLayouts,
  'confirm-import'(){templateGroup='custom';data.custom.push(pendingTemplate);save();closeDialog();render();},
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
    draft.history.unshift(model.snapshot(draft,'更换模板前'));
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
    edit(r=>r.entries.push({id,title:'',text:'',confirmed:true}));
    const group=root.querySelector('.editing [data-entry="'+id+'"]');
    group.querySelector('input').focus();
    reveal(group);
  },
  'entry-up'(id){moveEditorRow('entry',id,-1);},
  'entry-down'(id){moveEditorRow('entry',id,1);},
  'row-add'(key){
    const item=model.row(key);
    edit(r=>r.rows[key].push(item));
    const field=root.querySelector('[data-bind="row:'+item.id+':title"]');
    field?.closest('.editor-group')?.classList.add('just-added');
    field?.focus();
  },
  'row-up'(id){moveEditorRow('row',id,-1);},
  'row-down'(id){moveEditorRow('row',id,1);},
  'row-remove'(id){
    const key=panel==='profile'?'contacts':panel;
    edit(r=>r.rows[key]=r.rows[key].filter(item=>item.id!==id));
  },
  'entry-remove'(id){edit(r=>r.entries=r.entries.filter(e=>e.id!==id));},
  'entry-confirm'(id){edit(r=>model.sectionItems(r,panel).find(e=>e.id===id).confirmed=true);},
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
    const r=versionOwner();
    r.history.unshift(model.snapshot(r,dialog.querySelector('[data-bind=history-note]').value.trim()));
    save();
    if(page==='home'){filter.selected=r.id;closeDialog();render();}
    else showHistory();
  },
  'compare-drafts'(){
    const r=versionOwner();
    view.compareVersions({dialog,openDialog},'对比简历',[r,...data.drafts.filter(d=>d!==r)].map(d=>({content:d,label:d.name+(d.archived?'（已归档）':'')})),0,1);
  },
  'compare-history'(){
    const history=versionOwner().history;
    view.compareVersions({dialog,openDialog},'比较历史版本',history.map((v,i)=>({content:v.content,label:'V'+(history.length-i)+' · '+(v.note||model.dateLabel(v.at))})),1,0);
  },
  'view-version'(id){
    const owner=versionOwner();
    const v=owner.history.find(item=>item.id===id);
    const diff=model.differences(v.content,owner),changes=diff.sections;
    const matchLabel=m=>m&&!m.ruleVersion?'旧版分析，请重新评估':m?.assessable===false?'暂无法评估':m?`覆盖率 ${Number(m.score)}% · ${esc(m.text.slice(0,70))}${m.text.length>70?'…':''}`:'未分析';
    const difference=changes.includes('岗位匹配')?`<p>当前稿　${matchLabel(owner.match)}<br>历史稿　${matchLabel(v.content.match)}</p>`:'';
    openDialog('历史版本',`<div class="version-switch"><button aria-pressed="true">内容差异</button><button aria-pressed="false">历史版式</button></div>
      <div class="version-reading"><div class="version-text"><p>${changes.length?'与当前稿有差异的内容包括 '+changes.join('、'):'内容与当前稿一致。'}</p>${difference}<p>${model.dateLabel(v.at)}　${esc(v.note)}</p>${view.textChanges(v.content,owner,'历史版本','当前稿',diff)}</div><div class="preview-scroll dialog-preview" id="version-preview" hidden></div></div>
      ${owner.archived?'':'<fieldset class="restore-options"><legend>恢复正文与版式时</legend><label><input type="checkbox" id="restore-name"> 同时恢复稿件名称</label><label><input type="checkbox" id="restore-job"> 同时恢复求职方向和岗位分析</label></fieldset>'}
      <div class="dialog-actions">${button('返回记录',page==='home'?'close':'history',{kind:'outline'})}${owner.archived?'':button('恢复此版本','restore',{id,kind:'primary'})}</div>`,true);
    const paper=dialog.querySelector('#version-preview'),text=dialog.querySelector('.version-text');
    const switches=dialog.querySelectorAll('.version-switch button');
    switches.forEach((tab,i)=>tab.onclick=()=>{
      for(const item of switches)item.setAttribute('aria-pressed',String(tab===item));
      paper.hidden=!i;text.hidden=!!i;
      paper.parentElement.scrollTop=0;
      if(i)showPages(paper,paginate(v.content),.85);
    });
  },
  restore(id){
    const r=versionOwner(),v=r.history.find(item=>item.id===id);
    if(r.archived)return;
    filter.selected=r.id;filter.query='';undo.delete(r.id);redo.delete(r.id);
    data.drafts[data.drafts.indexOf(r)]=model.restore(r,v,{name:dialog.querySelector("#restore-name")?.checked,job:dialog.querySelector("#restore-job")?.checked});save();closeDialog();render();
    notify('已恢复历史版本。恢复前的稿件已记录。');
  },
  'zoom-in'(){fitSheet=false;zoom=Math.min(2,zoom+.15);refreshPreview(true);},
  'zoom-out'(){fitSheet=false;zoom=Math.max(.55,zoom-.15);refreshPreview(true);},
  download:showDownload,
  'download-zoom-in'(){scaleDownload(.15);},
  'download-zoom-out'(){scaleDownload(-.15);},
  export:exportPdf,
  print:printPdf
};
document.addEventListener('keydown',event=>{
  if(event.key!=='Escape'||dialog.open)return;
  const menu=root.querySelector('.manage-menu[open]');
  if(menu){menu.open=false;menu.querySelector('summary').focus();}
});
document.addEventListener('click',event=>{
  const action=event.target.closest('[data-action]');
  const menu=root.querySelector('.manage-menu[open]');
  if(menu&&(!menu.contains(event.target)||action))menu.open=false;
  if(action && !action.disabled) {
    const kind=action.dataset.action;
    if(kind==='fold-entry'){
      const group=action.closest('[data-entry]');
      foldEntry(group,!group.classList.contains('folded'));
      return;
    }
    if(kind==='row-remove' || kind==='entry-remove' || kind==='shape-remove'){
      const label=kind==='row-remove'?'移除这条记录？':kind==='entry-remove'?'从这份简历移除此经历？':'移除此图形？';
      confirmRemoval(action,label,()=>{
        actions[kind](action.dataset.id);
        root.querySelector('[data-action=undo]')?.focus({preventScroll:true});
      });
    }
    else if(kind==='download')showDownload();
    else actions[action.dataset.action]?.(action.dataset.id);
    return;
  }
  const block=event.target.closest('#editor-preview [data-section]');
  if(block){
    const selector=block.dataset.entry?'.editing [data-entry="'+CSS.escape(block.dataset.entry)+'"] '+(block.dataset.section==='entries'?'textarea':':is(input,textarea)'):block.dataset.section==='profile'?'[data-bind="ep:name"]':'.editing input,.editing textarea';
    focusPanel(block.dataset.section,selector);
  }
});
document.addEventListener('focusin',event=>{
  if(event.target.dataset.bind!==lastEdit)lastEdit='';
  if(page==='editor'){
    const preview=root.querySelector('#editor-preview');
    if(preview)delete preview.dataset.following;
    markSelection();
  }
});
document.addEventListener('input',event=>{
  const el=event.target,key=el.dataset.bind;
  if(el.getAttribute('aria-describedby')==='entry-error'){
    el.removeAttribute('aria-describedby');root.querySelector('#entry-error')?.remove();
  }
  if(el.hasAttribute('aria-invalid'))el.removeAttribute('aria-invalid');
  if(el.id==='library-search'||el.id==='library-usage'){
    libraryFilter[el.id==='library-search'?'query':'usage']=el.value;
    root.querySelector('#library-list').innerHTML=view.libraryRows(data.library,data.drafts,libraryFilter);
    inspectMaterial();
    return;
  }
  if(el.id==='draft-search' || el.id==='draft-sort'){
    filter[el.id==='draft-search'?'query':'sort']=el.value;
    root.querySelector('#draft-list').innerHTML=view.draftRows(data.drafts,filter);
    watchDraftList();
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
      if(field==='type'){
        delete entry.destination;
        el.closest('section').querySelector('[data-bind$=":destination"]').value=model.destination(entry);
        view.refreshExample(el.closest('section'),value);
      }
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
    guidePreview();
    save(); return;
  }
  if(scope==='l'){
    libraryDraft[id]=value;
    updateImpact();
    if(id==='type')view.refreshExample(dialog,value);
    return;
  }
  if(!['ep','row','title','draft','entry','style','visible','shape','template'].includes(scope))return;
  const r=current();
  if (lastEdit!==key || event.inputType==='insertReplacementText' || ['template','visible'].includes(scope)){recordEdit(r,key==='draft:name');lastEdit=key;}
  if(scope==='ep')r.profile[id]=value;
  if(scope==='row')r.rows[panel==='profile'?'contacts':panel].find(item=>item.id===id)[field]=value;
  if(scope==='title')r.titles[id]=value;
  if(scope==='ep'||scope==='row')view.updateRequiredFields(root,r);
  if(scope==='draft')r[id]=value;
  if(scope==='entry')r.entries.find(e=>e.id===id)[field]=value;
  if(scope==='style')r.style[id]=value;
  if(scope==='shape')r.shapes.find(s=>s.id===id)[field]=value;
  if(scope==='visible')r.hidden=el.checked?r.hidden.filter(k=>k!==id):[...new Set([...r.hidden,id])];
  if(scope==='template')applyTemplate(r,allTemplates().find(t=>t.id===value));
  commitEdit(r);
  const tally=root.querySelector('.module-nav [aria-current=true] small');
  if(tally)tally.textContent=view.moduleTotal(r,panel)||'';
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
  if(el.dataset.bind==='material-draft'){libraryFilter.target=el.value;updateMaterialAction();}
  if(el.id==='template-group'){
    templateGroup=el.value;render();
    root.querySelector('#template-group').focus({preventScroll:true});
    return;
  }
  if(el.id==='template-source'){
    templateSource=el.value;
    paintTemplates();
    reveal(root.querySelector('.template-grid'));
    return;
  }
  if(el.id==='compare-layout'){
    pendingTemplate=allTemplates().find(t=>t.id===el.value);
    dialog.querySelectorAll('[data-action=compare-option]').forEach(item=>item.setAttribute('aria-pressed',String(item.dataset.id===el.value)));
    updateFavorite();
    comparison.layout=layoutFor(comparison.source,pendingTemplate);
    drawComparison();
    const preview=dialog.querySelector('#template-preview');
    preview.scrollTo(0,0);
    reveal(preview.firstElementChild);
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
  if(event.target.matches?.('#editor-preview [data-section]')&&['Enter',' '].includes(event.key)){
    event.preventDefault();event.target.click();return;
  }
  if(event.target.closest?.('.sample-controls')&&!event.altKey&&!event.metaKey&&!event.ctrlKey){
    const buttons=[...root.querySelectorAll('.sample-controls button')];
    const index=buttons.indexOf(event.target);
    const to={ArrowLeft:index-1,ArrowRight:index+1,Home:0,End:buttons.length-1}[event.key];
    if(Number.isInteger(to)){
      event.preventDefault();
      const next=buttons[(to+buttons.length)%buttons.length];
      next.focus({preventScroll:true});
      next.click();
    }
    return;
  }
  if(page!=='editor'||document.querySelector('dialog[open]')||event.isComposing||!(event.ctrlKey||event.metaKey))return;
  const key=event.key.toLowerCase();
  if(key==='s'){event.preventDefault();showHistory();return;}
  if(event.target.matches('textarea,input,select'))return;
  if(key==='z'||key==='y'){
    event.preventDefault();
    if(key==='y'||event.shiftKey)actions.redo();else actions.undo();
  }
});
window.addEventListener('hashchange',route);
window.addEventListener('resize',()=>{
  root.querySelector('.editor-grid')?.resizeSplit?.();
  if(page==='wizard')guidePreview();
  if(!dragging)refreshPreview(true);
  drawComparison();
  if(dialog.open)dialog.querySelector('.pair-pages')?.redraw();
});
route();
if(loaded.error)showSaveError(loaded.error);
