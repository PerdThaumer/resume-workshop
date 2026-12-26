import {esc,icon} from './ui.js';
import {materialItems,templates,types,pendingEntries,deliveryChecks,dateLabel} from './model.js';
import {hasPreviewContent,paginate} from './preview.js';

import {panels,panelIcons} from './views.js';
import {visibleResumeText,ruleVersion} from './match.js';

const quick=['profile','education','internship','projects','entries','skills'];
function fileIcon(name){
  if(/\.pdf$/i.test(name))return 'pdf';
  if(/\.(?:png|jpe?g|gif|webp|bmp)$/i.test(name))return 'photo';
  return /\.docx$/i.test(name)?'word':'logo';
}
const byRecent=(a,b)=>b.updated.localeCompare(a.updated);
const row=(symbol,title,detail,attr)=>`<button class="wb-row" ${attr}>${icon(symbol,20)}<span><strong>${esc(title)}</strong><small>${esc(detail)}</small></span>${icon('arrow',17)}</button>`;
const tool=k=>'data-wb="'+k+'"';
const action=(key,id='')=>'data-action="'+key+'" data-id="'+esc(id)+'"';
export function workbench(ctx,ops,selectedId){
  const {data,root,layoutFor,openSection,sampleResume}=ctx;
  const active=data.drafts.filter(r=>!r.archived).sort(byRecent);
  const latest=active.find(r=>r.id===selectedId)||active[0],jobs=data.imports||[];
  ctx.selectWorkingDraft(latest?.id);
  const review=r=>{const e=pendingEntries(r)[0];if(e)openSection(r,e.key,'[data-entry="'+CSS.escape(e.id)+'"] textarea');};
  const waiting=active.filter(r=>pendingEntries(r).length);
  const pending=waiting.reduce((n,r)=>n+pendingEntries(r).length,0);
  const activeLayout=latest&&hasPreviewContent(latest)?paginate(latest):null;
  const suggestions=[];
  const section=(id,name,note)=>suggestions.push(row(id==='entries'?'folder':id==='target'?'profile':id,name,note,tool(id)));
  if(!latest&&data.wizard)suggestions.push(row('pencil','继续分步填写',['基本资料','经历资料','补充问题','核对内容'][data.wizard.step],action('start')));
  if(latest){
    const checks=deliveryChecks(latest,activeLayout||undefined);
    const has=key=>checks.some(i=>i.key===key);
    if(waiting.includes(latest))suggestions.push(row('history','核对 '+pendingEntries(latest).length+' 段经历',latest.name,tool('review')));
    if(activeLayout?.warnings.length)suggestions.push(row('layout','检查版式',activeLayout.warnings[0],tool('deliver')));
    if(has('name')||has('contact'))section('profile','补全基本资料','导出前需填写姓名和联系方式');
    if(has('education'))section('education','补充教育背景','填写学校、专业和课程');
    const experience=checks.find(i=>i.action==='补充经历');
    if(experience)section(!latest.hidden.includes('entries')?'entries':experience.key,'补充经历','填写实际分工和成果');
    if(has('target'))section('target','填写求职方向','明确这份简历的投递岗位');
    if(has('skills'))section('skills','整理专业技能','补充熟练程度和使用场景');
    if(suggestions.length<2)suggestions.push(row('grid','比较版式','用这份简历试排其他模板',tool('templates')));
    if(!checks.some(i=>i.required)&&!activeLayout?.warnings.length)suggestions.push(row('download','检查与下载','核对分页，导出 PDF 或 Word',tool('deliver')));

  }else{
    if(!data.wizard)suggestions.push(row('pencil','分步填写','按提示填写资料和经历',action('start')));
    suggestions.push(row('chat','AI 带我写','通过问答整理第一份初稿','data-tool="interview"'));
    suggestions.push(row('plus','空白简历','直接进入编辑器',action('blank')));
  }
  const entries=[...data.library].sort(byRecent);
  const hasPaper=latest&&hasPreviewContent(latest);
  const title=latest?latest.name.trim()||'未命名简历':'用已有材料起草';
  const info=latest?[latest.profile.target,latest.style.name,activeLayout?activeLayout.count+' 页':'尚未填写正文'].filter(Boolean).join(' · '):'从课程报告、实习证明或旧简历中提取经历。';
  const score=latest?.match;
  const metric=!score?'岗位匹配':score.ruleVersion!==ruleVersion||score.source!==visibleResumeText(latest)?'岗位匹配 · 待更新':
    score.total&&score.assessable?'要求满足度 '+Number(score.fulfillment)+'%':'查看岗位要求';
  const currentPending=latest?pendingEntries(latest).length:0;
  const area=root.querySelector('.workbench');
  area.dataset.draft=latest?.id||'';
  area.innerHTML=`<header class="wb-head"><h1>工作台</h1>
    ${latest?`<div class="actions wrap">

      <button class="button outline" data-wb="import">${icon('upload',16)}导入材料</button>
      ${data.wizard?'<button class="button outline" data-action="start">继续分步填写</button>':''}
      <a class="button primary" href="#create">${icon('plus',17)}新建简历</a>
    </div>`:''}</header>
  <div class="wb-queue" aria-live="polite"></div>
  <div class="wb-top">
    <section class="wb-cover">
      <div class="wb-copy">
      ${active.length>1?`<label class="wb-switch">${icon('logo',16)} 切换简历（${active.indexOf(latest)+1}/${active.length}）<select aria-label="切换简历">${active.map((r,i)=>`<option value="${esc(r.id)}" ${r===latest?'selected':''}>${i+1}. ${esc(r.name||'未命名简历')} · ${esc(dateLabel(r.updated))}</option>`).join('')}</select></label>`:''}
      <h2 title="${esc(title)}">${esc(title)}</h2><p>${esc(info)}</p>
      ${latest?`<div class="wb-meta"><span>${materialItems(latest).filter(({key})=>!latest.hidden.includes(key)).length} 条记录</span>${currentPending?'<b>'+currentPending+' 段待核对</b>':''}<time>${dateLabel(latest.updated)} 更新</time></div>`:''}
      <div class="actions wrap">${latest?`<button class="button primary" ${action('open',latest.id)}>继续编辑 ${icon('arrow',17)}</button>
      <button class="button outline" data-wb="match" aria-label="${score?'岗位匹配 · ':''}${metric}">${metric}</button>`:
      `<button class="button primary" data-wb="import">${icon('upload',18)}导入文件或文件夹</button>`}</div>
      ${latest?'':'<small class="wb-hint">也可将 PDF、Word 或图片拖到此处</small>'}</div>
      <button class="wb-art" ${hasPaper?action('preview-recent',latest.id):action('template-preview','clean')} aria-label="${hasPaper?'预览当前简历':'预览模板示例'}"><span class="wb-sheet" aria-hidden="true"></span><span class="wb-caption">${hasPaper?'预览简历':'模板示例'} ${icon('expand',15)}</span></button>
    </section>
    <section class="wb-next"><header><h2>${latest?'下一步':'直接填写'}</h2>${waiting.length>1||pending&&!waiting.includes(latest)?`<button class="button text" data-wb="pending">全部待核对（${pending}）</button>`:''}</header>${suggestions.slice(0,3).join('')}</section>
  </div>
  ${latest?`<nav class="quick-edit" aria-label="快速编辑"><strong>快速编辑</strong>${quick.map(k=>`<button data-wb="${k}">${icon(panelIcons[k]||k,16)}${esc(latest.titles?.[k]||panels[k])}</button>`).join('')}<button popovertarget="wb-modules">更多栏目 ${icon('grid',15)}</button></nav>
  <section class="wb-modules"  popover id="wb-modules"><header><h2>更多栏目</h2><button popovertarget="wb-modules" aria-label="关闭">${icon('close',18)}</button></header>
    <div>${Object.entries(panels).filter(([key])=>!quick.includes(key)).map(([key,label])=>`<button data-wb="${key}">${icon(panelIcons[key]||key,19)}${esc(latest.titles?.[key]||label)}</button>`).join('')}</div>
  </section>`:''}
  <div class="wb-lists">
    ${jobs.length?`<section><header><h2>最近导入</h2><button data-wb="jobs">全部记录（${jobs.length}） ${icon('arrow',16)}</button></header>
      ${jobs.slice(0,6).map((j,i)=>row(fileIcon(j.files[0].name),j.files[0].name,(j.target?j.target+' · ':'')+j.files.length+' 份文件 · '+dateLabel(j.at),tool('job'+i))).join('')}</section>`:''}
    <section><header><h2>最近经历</h2><button data-wb="library">资料库（${entries.length}） ${icon('arrow',16)}</button></header>
      ${entries.slice(0,4).map(e=>row(({research:'education',award:'contest',volunteer:'profile',other:'logo'})[e.type]||e.type,(e.title===e.sourceFile?e.raw.slice(0,30):e.title)||types[e.type],(latest?(materialItems(latest,e.id).length?'查看稿中内容':'加入当前简历')+' · ':'')+types[e.type]+' · '+dateLabel(e.updated)+(e.title===e.sourceFile?'':' · '+e.raw),latest?action('use-material',e.id):action('library-edit',e.id))).join('')||row('plus','记录第一段经历','课程作业、社团活动、竞赛或个人项目',action('library-new'))}</section>
  </div>`;
  if(!data.drafts.length&&!entries.length&&!jobs.length){
    area.querySelector('.wb-lists').outerHTML=`<section class="wb-choices">
      <header><h2>从模板开始</h2><a href="#templates">全部模板 ${icon('arrow',16)}</a></header>
      <div>${templates.slice(0,3).map(t=>`<button ${action('template-preview',t.id)}>
        <span class="wb-mini" aria-hidden="true"></span>
        <span><strong>${esc(t.name)}</strong><small>${esc(t.detail)}</small></span>${icon('arrow',18)}</button>`).join('')}</div></section>`;
    area.querySelectorAll('.wb-mini').forEach((el,i)=>el.append(layoutFor(null,templates[i]).pages.firstElementChild));
  }
  ops.refreshQueue(ctx);
  const sheet=area.querySelector('.wb-sheet');
  sheet.append((activeLayout||paginate(sampleResume())).pages.firstElementChild);
  const observer=new ResizeObserver(entries=>{
    if(!area.isConnected)return observer.disconnect();
    for(const {target} of entries)target.firstElementChild.style.transform='scale('+target.clientWidth/794+')';
  });
  area.querySelectorAll('.wb-mini,.wb-sheet').forEach(el=>observer.observe(el));
  const selector=area.querySelector('.wb-switch select');
  if(selector)selector.onchange=()=>{
    observer.disconnect();
    workbench(ctx,ops,selector.value);
    area.querySelector('.wb-switch select')?.focus({preventScroll:true});
  };
  if(!jobs.length&&latest)area.querySelector('.wb-lists').classList.add('only-materials');
  area.querySelector('.wb-cover').onclick=event=>{
    if(!latest||event.target.closest('button,select,label,a')||window.getSelection()?.toString())return;
    ctx.openResume(latest);
  };
  area.ondragover=e=>{
    if(!e.dataTransfer.types.includes('Files'))return;
    e.preventDefault();
    area.classList.add('receiving');
  };
  area.ondragleave=e=>{if(!area.contains(e.relatedTarget))area.classList.remove('receiving');};
  area.ondrop=e=>{
    e.preventDefault();
    area.classList.remove('receiving');
    if(e.dataTransfer.files.length)ops.imports(ctx,Array.from(e.dataTransfer.files));
  };
  function reviewPending(){
    if(waiting.length===1)return review(waiting[0]);
    ctx.openDialog('待核对经历',`<div class="workbench-review">${waiting.map((d,i)=>{
      const list=pendingEntries(d);
      return row('history',d.name||'未命名简历',list.length+' 段待核对 · '+(list[0].title||'校园经历'),'data-review-index="'+i+'"');
    }).join('')}</div>`);
    for(const button of ctx.dialog.querySelectorAll('[data-review-index]')){
      button.onclick=()=>review(waiting[Number(button.dataset.reviewIndex)]);
    }
  }
  const handlers={
    target:()=>openSection(latest,'profile','[data-bind="ep:target"]'),
    deliver:()=>ctx.delivery(latest),
    import:()=>ops.imports(ctx),jobs:()=>ops.records(ctx),match:()=>ops.match(ctx,latest),review:()=>review(latest),
    templates:()=>location.hash='templates/'+latest.id,library:()=>location.hash='library',pending:reviewPending};
  for(const b of area.querySelectorAll('[data-wb]')){
    const k=b.dataset.wb;
    b.onclick=handlers[k]||(k.startsWith('job')?()=>ops.reviewFiles(ctx,jobs[Number(k.slice(3))]):()=>openSection(latest,k));
  }
}
