import {examples, fields, types, sections, dateLabel} from './model.js';
import {icon, button, input, esc} from './ui.js';
import {hasPreviewContent} from './preview.js';

export const tabs={home:['工作台','home'],resumes:['简历','logo'],library:['资料库','layers'],templates:['模板中心','grid']};
export const importStatusLabels={
  queued:'排队中',extracting:'正在读取文件',summarizing:'正在调用模型',parsed:'已解析，待确认汇总',
  review:'待核对',failed:'处理失败'
};
export function importStatusLabel(status){return importStatusLabels[status]||status||'处理中';}
export function shell(page,content,session={}) {
  const active=Object.keys(tabs).includes(page)?page:'home';
  const user=session?.user;
  return `<div class="app-shell"><aside class="sidebar"><a class="brand" href="#home"><span>${icon('logo',23)}</span>简历工坊</a>
    <nav aria-label="主导航">${Object.entries(tabs).map(([key,[label,symbol]])=>`<a href="#${key}" ${key===active?'aria-current="page"':''}>${icon(symbol)}${label}</a>`).join('')}</nav>
    <div class="sidebar-tools"><span id="save-status" class="save-status" aria-live="polite">已保存</span>${user?`<span class="user-chip" title="${session.multi?'本地账号':'本机数据'}">${icon('layers',15)}<span>${esc(user.name||'本机用户')}</span></span>`:''}
      ${button('设置','settings',{symbol:'settings',kind:'text'})}</div>
    </aside>
    <main class="main ${page==='editor'?'workspace-editor':''}">${content}</main></div>`;
}

function templateCard(item) {
  return `<button class="template-card" type="button" data-action="template-preview" data-id="${esc(item.id)}">
    <span class="thumb-art thumb-${item.layout}" aria-hidden="true"><span class="template-sheet"></span></span>
    <span class="template-title">${esc(item.name)}<small class="sheet-count"></small>${icon('arrow',16)}</span>
    <span class="template-description">${esc(item.detail)}</span></button>`;
}

export function draftRows(drafts, query='', archived=false, sort='recent') {
  const term=query.trim().toLowerCase();
  const results=drafts.filter(r=>Boolean(r.archived)===archived &&
    [r.name||'',r.profile?.target||'',r.profile?.name||''].some(value=>value.toLowerCase().includes(term)));
  results.sort((a,b)=>sort==='name'?a.name.localeCompare(b.name,'zh-CN'):b.updated.localeCompare(a.updated));
  if(!results.length){
    const message=term?'找不到匹配的简历，请更换关键词。':archived?'还没有归档的简历。':
      drafts.length?'所有简历都已归档，可切换到归档列表恢复。':'还没有简历。可以从经历生成、导入文件夹或新建空白稿开始。';
    return `<p class="empty-record">${message}</p>`;
  }
  return results.map(r=>{
    const pending=r.entries.filter(entry=>!entry.confirmed).length;
    return `<div class="record">
    <span class="record-icon">${icon('logo',22)}</span>
    <div class="grow"><strong>${esc(r.name.trim() || '未命名简历')}</strong>
    <small>${esc(r.profile.target || '通用实习')} · ${r.entries.length} 段校园经历${pending?' · <b class="pending-dot">待确认 '+pending+'</b>':''}　${dateLabel(r.updated)} 更新</small></div>
    <div class="actions">${archived?button('恢复','unarchive',{id:r.id,kind:'outline'})+button('删除','draft-delete',{id:r.id,kind:'text'}):
      button('归档','archive',{id:r.id,kind:'text'})+button('复制','copy',{id:r.id,symbol:'copy',kind:'text'})+button('删除','draft-delete',{id:r.id,kind:'text'})+button('编辑','open',{id:r.id,symbol:'arrow',kind:'outline'})}</div></div>`;
  }).join('');
}

export function importRows(imports=[],{limit=6,query='',status='',allowDelete=false}={}) {
  if (!imports.length) return '<p class="empty-record">还没有导入任务。选择文件夹后，这里会保留处理进度和结果。</p>';
  const term=String(query||'').trim().toLowerCase();
  const filtered=imports.filter(job=>{
    if(status&&job.status!==status)return false;
    if(!term)return true;
    const files=(job.result?.files||[]).map(file=>file.path||file.name||'');
    return [job.target,job.stage,job.error,...files].some(value=>String(value||'').toLowerCase().includes(term));
  });
  if(!filtered.length)return '<p class="empty-record">没有符合条件的导入任务。请更换关键词或状态筛选。</p>';
  const visible=limit?filtered.slice(0,limit):filtered;
  return visible.map(job=>`<div class="record import-row">
    <span class="record-icon">${icon('upload',20)}</span>
    <div class="grow"><strong>${esc(job.target || '文件夹导入')}</strong>
    <small>${esc(importStatusLabel(job.status))} · ${job.fileCount} 个文件${job.error?' · '+esc(job.error.slice(0,64)):''}　${dateLabel(job.createdAt)}</small></div>
    <div class="actions">${button('查看','import-open',{id:job.id,kind:'outline'})}${allowDelete&&job.status==='failed'?button('重试','import-retry-id',{id:job.id,kind:'outline',symbol:'refresh'}):''}${allowDelete?button('移除','import-delete',{id:job.id,kind:'text'}):''}</div></div>`).join('');
}
function startOptions(){
  return `<div class="start-options">
    <button class="start-option" data-action="start"><span class="start-icon">${icon('pencil',22)}</span><strong>从经历写起</strong><span>先用自己的话写下做过的事，再逐步整理。</span></button>
    <button class="start-option" type="button" data-action="import-folder"><span class="start-icon">${icon('folderPlus',22)}</span><strong>导入文件夹</strong><span>读取本机的 PDF、Word 和文本资料，调用你的模型 API 生成候选草稿。</span></button>
    <button class="start-option" type="button" data-action="blank"><span class="start-icon">${icon('plus',22)}</span><strong>新建空白简历</strong><span>已经有一份简历，想直接从模板开始。</span></button>
  </div>`;
}
export function home(data,imports=[],modelSettings={}) {
  const active=data.drafts.filter(r=>!r.archived);
  const latest=[...active].sort((a,b)=>b.updated.localeCompare(a.updated))[0];
  const pending=active.reduce((count,resume)=>count+resume.entries.filter(entry=>!entry.confirmed).length,0);
  const latestPending=latest?latest.entries.filter(entry=>!entry.confirmed):[];
  const ready=Boolean(modelSettings?.ready || modelSettings?.configured);
  const next=[];
  if(data.wizard) next.push({label:'继续填写经历（'+(stepNames[data.wizard.step]||'填写中')+'）',action:'start',id:''});
  if(!ready) next.push({label:'配置模型 API',action:'settings',id:''});
  if(latest) {
    const missingField=!latest.profile.name.trim()?'name':!latest.profile.contact.trim()?'contact':'';
    if(missingField) next.push({label:'补全姓名或联系方式',action:'open',id:latest.id+'|profile|'+missingField});
    if(latestPending.length) next.push({label:`核对 ${latestPending.length} 段未确认经历`,action:'open',id:latest.id+'|entries|'+latestPending[0].id});
    if(!latest.entries.length) next.push({label:'为这份简历添加经历',action:'open',id:latest.id+'|entries'});
  }
  const setup=!ready?`<section class="setup-banner"><span class="start-icon">${icon('key',20)}</span><div class="grow"><strong>还没有配置模型服务</strong><p>导入文件夹后需要调用你自己的模型 API 才能汇总成简历。资料解析仍可在本机离线完成。</p></div>${button('配置 API','settings',{kind:'outline'})}</section>`:'';
  const latestCard=latest?`<section class="continue-card"><div class="continue-copy">
      <p class="kicker">继续编辑</p><h2>${esc(latest.name.trim() || '未命名简历')}</h2>
      <p>${esc(latest.profile.target || '通用实习')} · ${esc(latest.style.name)} · ${latest.entries.length} 段校园经历${latest.lastMatch?` · ${latest.lastMatch.stale?'JD 需重新分析':`JD 匹配 ${latest.lastMatch.score} 分`}`:''}</p>
      <div class="actions wrap">${button('继续编辑','open',{id:latest.id,kind:'primary',symbol:'arrow'})}${button('查看全部简历','goto',{id:'resumes',kind:'outline'})}</div>
    </div><button class="workbench-paper" type="button" data-action="open" data-id="${esc(latest.id)}" aria-label="继续编辑最近的简历"><span class="workbench-sheet" aria-hidden="true"></span></button></section>`:
    `<section class="empty-workbench"><p class="kicker">开始一份新简历</p><h2>从这三种方式开始</h2><p>不用先想好完整结构。写一段经历、导入一套资料，或从空白稿开始都可以。</p>${startOptions()}</section>`;
  const stats=`<div class="stat-grid">
    <div class="stat-card"><span>进行中的简历</span><strong>${active.length}</strong><small>共 ${data.drafts.length} 份，含归档</small></div>
    <div class="stat-card"><span>待确认经历</span><strong>${pending}</strong><small>${pending?'导出前需要逐段确认':'已全部确认'}</small></div>
    <div class="stat-card"><span>经历资料</span><strong>${data.library.length}</strong><small>可复用到不同岗位稿</small></div>
    <div class="stat-card"><span>最近导入</span><strong>${imports.length}</strong><small>${ready?'模型服务已配置':'等待配置模型 API'}</small></div>
  </div>`;
  return `<div class="workbench">
    <div class="page-heading workbench-heading"><div><p class="kicker">本地工作台</p><h1>工作台</h1><p>继续当前简历，或者从本机文件夹里整理一份初稿。</p></div>
      <div class="actions wrap">${button('导入文件夹','import-folder',{kind:'primary',symbol:'folderPlus'})}${button('JD 匹配','jd-match',{kind:'outline',symbol:'target'})}${button(data.wizard?'继续填写经历':'从经历生成','start',{kind:'outline',symbol:'arrow'})}${button('新建空白','blank',{kind:'outline',symbol:'plus'})}</div></div>
    ${setup}${latestCard}${stats}
    ${next.length?`<section class="dash-section next-steps"><div class="section-head"><h2>下一步</h2><span class="muted">根据当前资料自动整理</span></div><div class="next-list">${next.slice(0,4).map(item=>button(item.label,item.action,{id:item.id,kind:'outline',symbol:'arrow'})).join('')}</div></section>`:''}
    <div class="workbench-columns">
      <section class="workbench-panel"><div class="section-head"><h2>最近导入</h2><button class="text-link" data-action="import-folder">导入资料 ${icon('arrow',15)}</button></div><div class="record-list">${importRows(imports)}</div></section>
      <section class="workbench-panel"><div class="section-head"><h2>最近经历</h2><a class="text-link" href="#library">全部资料 ${icon('arrow',15)}</a></div>
        ${data.library.length?data.library.slice(0,4).map(item=>`<div class="mini-record"><strong>${esc(item.title || types[item.type])}</strong><small>${esc(types[item.type])} · ${dateLabel(item.updated)}</small></div>`).join(''):'<p class="empty-record">还没有保存的经历。完成一次填写或导入后，这里会积累可复用的素材。</p>'}
      </section>
    </div></div>`;
}
export function resumeList(data,filter) {
  const active=data.wizard?`<section class="setup-banner"><span class="start-icon">${icon('pencil',20)}</span><div class="grow"><strong>有一份经历填写进行到一半</strong><p>已填写到「${stepNames[data.wizard.step]||'填写中'}」，继续完成后可以生成简历。</p></div>${button('继续填写','start',{kind:'outline'})}</section>`:'';
  return `<div class="standard resumes-page">
    <div class="section-head page-heading"><div><h1>简历</h1><p>管理不同岗位的稿件，保留原稿，复制后再修改。</p></div><div class="actions wrap">${button('新建空白','blank',{kind:'outline',symbol:'plus'})}${button(data.wizard?'继续填写':'从经历生成','start',{kind:'primary',symbol:'arrow'})}</div></div>
    ${active}
    <div class="draft-tools"><div class="actions">${['全部简历','已归档'].map((label,i)=>`<button class="filter-tab" data-action="filter" data-id="${i}" aria-pressed="${filter.archived===Boolean(i)}">${label} (${data.drafts.filter(r=>Boolean(r.archived)===Boolean(i)).length})</button>`).join('')}</div>
      <input type="search" id="draft-search" aria-label="搜索简历" placeholder="搜索名称、岗位或姓名" value="${esc(filter.query)}">
      <select aria-label="简历排序" id="draft-sort"><option value="recent">最近更新</option><option value="name" ${filter.sort==='name'?'selected':''}>名称排序</option></select></div>
    <div id="draft-list" class="record-list" aria-live="polite">${draftRows(data.drafts,filter.query,filter.archived,filter.sort)}</div>
  </div>`;
}
function draftPicker(drafts,selected){
  const available=drafts.filter(r=>!r.archived);
  if(!available.length)return '';
  return `<label class="draft-picker">预览内容<select id="template-source">
    <option value="">示例简历</option>
    ${available.map(r=>`<option value="${esc(r.id)}" ${r.id===selected?'selected':''}>${esc(r.name.trim() || '未命名简历')} · ${hasPreviewContent(r)?dateLabel(r.updated):'空稿，示例预览'}</option>`).join('')}
  </select></label>`;
}
export function templateCenter(templates,drafts,selected) {
  return `<div class="standard templates"><div class="section-head page-heading"><div><h1>模板中心</h1><p>用同一份内容比较版式和页数。</p></div>${button('上传模板或参考','import-template',{kind:'outline',symbol:'upload'})}</div>
    ${draftPicker(drafts,selected)}
    <div class="template-grid">${templates.map(templateCard).join('')}</div></div>`;
}
export function templateToolbar(templates,selected,imported){
  return `<div class="template-toolbar">
    ${imported?'':`<div class="compare-options" role="group" aria-label="比较版式">${templates.map(t=>
      `<button data-action="compare-option" data-id="${esc(t.id)}" aria-pressed="${t.id===selected}"><strong>${esc(t.name)}</strong><span>${esc(t.detail)}</span></button>`).join('')}</div>`}
    ${imported?'<strong>导入预览</strong>':`<select id="compare-layout" aria-label="切换预览版式">${templates.map(t=>`<option value="${esc(t.id)}" ${selected===t.id?'selected':''}>${esc(t.name)}</option>`).join('')}</select>`}
    <output id="compare-count" aria-live="polite"></output>
    <button type="button" data-action="template-zoom" aria-pressed="false">放大</button>
  </div>`;
}
const categoryHints={
  course:'课程调研、小组展示',
  club:'社团招新、活动策划',
  contest:'数学建模、作品答辩',
  personal:'个人网站、实用工具'
};
function categoryArt(type){
  return `<span class="category-art" data-category="${esc(type)}" aria-hidden="true"></span>`;
}
function libraryStarters(){
  return `<section class="library-start"><h2>选择一类经历开始记录</h2>${categoryGrid('library-new')}</section>`;
}
function categoryGrid(action){
  return `<div class="category-grid">${Object.entries(types).map(([type,label])=>
      `<button class="category-choice" data-action="${action}" data-id="${type}">
        ${categoryArt(type)}
        <span class="category-copy"><strong>${label}</strong><span>${categoryHints[type]}</span></span>
        ${icon('arrow',19)}
      </button>`).join('')}</div>`;
}
export function libraryRows(items,drafts,filter){
  const query=filter.query.trim().toLowerCase();
  const visible=items.filter(item=>(!filter.type || item.type===filter.type) &&
    [item.title,item.raw,item.role,item.tools,item.outcome].some(value=>(value || '').toLowerCase().includes(query)));
  if(!visible.length)return '<p class="empty-record">没有符合条件的经历。试试其他关键词或类别。</p>';
  return visible.map(item=>{
    const used=drafts.filter(r=>r.entries.some(e=>e.source===item.id)).map(r=>r.name);
    return `<article class="library-row">${categoryArt(item.type)}<div class="grow">${item.title?`<small>${types[item.type]}</small>`:''}<h2>${esc(item.title || types[item.type])}</h2><p class="library-excerpt">${esc(item.raw)}</p>
    <small>${used.length?'已用于 '+esc(used.join('、')):'尚未用于简历'}</small></div><div class="actions">${button('编辑资料','library-edit',{id:item.id,kind:'outline',symbol:'pencil'})}${button('移除','library-remove',{id:item.id,kind:'text'})}</div></article>`;
  }).join('');
}
export function libraryView(items,drafts,filter,imports=[],importFilter={query:'',status:''}) {
  return `<div class="standard library"><div class="section-head page-heading"><div><h1>资料库</h1><p>经历只需记录一次，就能用在多份简历中。</p></div><div class="actions wrap">${button('导入文件夹','import-folder',{kind:'outline',symbol:'folderPlus'})}${button('添加经历','library-new',{kind:'primary',symbol:'plus'})}</div></div>
  ${items.length?`<div class="library-workspace"><nav class="library-index" aria-label="按经历类别筛选">${Object.entries({'':'全部经历',...types}).map(([key,label])=>
    `<button data-action="library-type" data-id="${key}" aria-pressed="${filter.type===key}"><span>${label}</span><small>${key?items.filter(item=>item.type===key).length:items.length}</small></button>`).join('')}</nav>
    <div class="library-results"><input type="search" id="library-search" aria-label="搜索经历资料" placeholder="搜索经历、分工或工具" value="${esc(filter.query)}"><div id="library-list" aria-live="polite">${libraryRows(items,drafts,filter)}</div></div></div>`:
    libraryStarters()}
  ${imports.length?`<section class="dash-section import-history"><div class="section-head"><h2>全部导入记录</h2><span class="muted">原文件、解析状态和来源记录</span></div>
    <div class="import-history-tools"><input type="search" id="import-search" aria-label="搜索导入任务" placeholder="搜索目标岗位、文件名或错误" value="${esc(importFilter.query)}"><select id="import-status" aria-label="按导入状态筛选"><option value="">全部状态</option>${Object.entries(importStatusLabels).map(([key,label])=>`<option value="${key}" ${importFilter.status===key?'selected':''}>${label}</option>`).join('')}</select></div>
    <div id="import-history-list" class="record-list" aria-live="polite">${importRows(imports,{limit:null,query:importFilter.query,status:importFilter.status,allowDelete:true})}</div></section>`:''}</div>`;
}
const titleExamples={course:'校园二手交易原型',club:'社团招新',contest:'建模竞赛',personal:'记账网页'};
export function experienceFields(item,prefix,all=false) {
  return `<div class="form-grid">${input('经历类别',prefix+'type',item.type,{options:types})}${input('经历名称（选填）',prefix+'title',item.title,{placeholder:'例如 '+titleExamples[item.type]})}</div>
    ${input('用自己的话描述经历',prefix+'raw',item.raw,{area:true,max:7000,placeholder:examples[item.type]})}
    <p class="writing-example">示例　<span>${esc(examples[item.type])}</span></p>
    ${all?Object.entries({role:'个人分工',tools:'方法和工具',outcome:'实际产出'}).map(([key,label])=>input(label,prefix+key,item[key],{max:800})).join(''):''}`;
}
export const reviewSwitchLabel=review=>review.showingLatest?'查看我的修改':'查看新整理稿';
export function refreshExample(container,type){
  container.querySelector('textarea').placeholder=examples[type];
  container.querySelector('.writing-example span').textContent=examples[type];
  container.querySelector('[data-bind$=":title"]').placeholder='例如 '+titleExamples[type];
}
const stepNames=['基本资料','校园经历','补充问题','核对内容'];
function reviewChoices(id,choice){
  return `<fieldset class="review-choices"><legend>这段内容要写进简历吗？</legend>
    ${Object.entries({accept:'采用这段',skip:'暂不使用'}).map(([value,label])=>
      `<label><input type="radio" name="decision-${esc(id)}" data-bind="decision:${esc(id)}" value="${value}" ${choice===value?'checked':''}>${label}</label>`).join('')}
  </fieldset>`;
}
export function wizardView(w,hasLibrary) {
  const headings=['填写基本资料','记录校园经历','补充经历细节','核对整理结果'];
  const help=['本页都可以稍后填写。下载前需要姓名和联系方式。','先写一段就够。说说你们做了什么、你负责哪部分。','只补充你记得的细节，留空即可跳过。','对照原话检查每段文字。暂不使用的经历会保存在资料库。'];
  let content;
  if (w.step===0) content=`<div class="form-grid">${['name','contact','school','target'].map(key=>input(fields[key],'p:'+key,w.profile[key],{placeholder:{contact:'邮箱或手机号',target:'例如 产品实习'}[key]})).join('')}</div>
    <details class="optional-profile" ${w.profile.major||w.profile.grade||w.profile.links?'open':''}><summary>专业、毕业时间与作品链接</summary>
    <div class="form-grid">${['major','grade','links'].map(key=>input(fields[key],'p:'+key,w.profile[key])).join('')}</div></details>`;
  if (w.step===1) content=w.entries.map((e,i)=>`<section class="editor-group">${w.entries.length>1?`<div class="section-head"><h2>经历 ${i+1}</h2>${button('移除','wizard-remove',{id:e.id,kind:'text'})}</div>`:''}${experienceFields(e,'w:'+e.id+':')}</section>`).join('')+
    `<div class="actions wrap">${button('再加一段经历','wizard-add',{kind:'outline',symbol:'plus'})}${hasLibrary?button('从资料库选','reuse',{kind:'text'}):''}${w.removed?.length?button('撤销移除','wizard-restore',{kind:'text',symbol:'undo'}):''}</div>`;
  if (w.step===2) content=w.entries.filter(e=>e.raw.trim()).map(e=>`<section class="editor-group"><h2>${esc(e.title || types[e.type])}</h2><p class="raw-text">${esc(e.raw)}</p>${(w.prompts[e.id] || []).map(([key,label])=>input(label,'w:'+e.id+':'+key,e[key],{max:800})).join('') || '<p>已有足够信息，可以继续核对。</p>'}</section>`).join('');
  if (w.step===3) content=w.entries.filter(e=>e.raw.trim()).map(e=>{
    const review=w.review[e.id];
    const sources=Object.entries({raw:'你的原话',role:'个人分工',tools:'方法与工具',outcome:'实际产出'})
      .filter(([key])=>e[key]?.trim())
      .map(([key,label])=>`<dt>${label}</dt><dd class="raw-text">${esc(e[key])}</dd>`).join('');
    return `<section class="editor-group"><h2>${esc(e.title || types[e.type])}</h2><div class="form-grid"><div><dl class="review-sources">${sources}</dl></div>
      <div>${review.alternative!==undefined?`<div class="review-change"><span>原始材料已更新</span>${button(reviewSwitchLabel(review),'review-switch',{id:e.id,kind:'text'})}</div>`:''}
      ${input('整理后的内容（可修改）','review:'+e.id,review.text,{area:true})}${reviewChoices(e.id,review.choice)}</div></div></section>`;
  }).join('');
  return `<div class="standard wizard"><a class="text-link" href="#home">${icon('back',17)}返回我的简历</a><ol class="steps" aria-label="制作进度">${stepNames.map((step,i)=>`<li ${i===w.step?'aria-current="step"':''} class="${i<w.step?'done':''}"><span>${i+1}</span>${step}</li>`).join('')}</ol>
    <div class="page-heading"><h1>${headings[w.step]}</h1><p>${help[w.step]}</p>${w.step===3?'<output class="review-count" aria-live="polite"></output>':''}</div><div class="wizard-fields">${content}</div>
    <div class="wizard-footer">${w.step?button(w.step===1?'返回基本资料':'上一步','wizard-back',{kind:'outline'}):''}<div class="actions">${w.step===1||w.step===3?button('手动编辑','wizard-manual',{kind:'text'}):''}${button(['填写校园经历','补充细节','核对内容','生成初稿'][w.step],'wizard-next',{kind:'primary',symbol:'arrow'})}</div></div></div>`;
}
export const panels={profile:'基本资料',...sections,layout:'版式设置',shapes:'绘图工具'};
export const shapeTypes={text:'文本框',rect:'矩形',line:'线条',image:'图片'};
function profileLabel(key,profile){
  return fields[key]+(['name','contact'].includes(key)&&!profile[key].trim()?'（下载前填写）':'');
}
export function updateRequiredFields(container,profile){
  for(const key of ['name','contact']){
    const label=container.querySelector('[data-bind="ep:'+key+'"]')?.closest('label').querySelector('span');
    if(label)label.textContent=profileLabel(key,profile);
  }
}
const swatches={'钴蓝':'#164b93','海蓝':'#284657','陶土':'#9b4428','松绿':'#23483d','石墨':'#30343b','靛青':'#414776','酒红':'#803746'};
function colorChoices(color){
  return `<fieldset class="color-choices"><legend>标题与分隔线颜色</legend>
    ${Object.entries(swatches).map(([name,hex])=>`<button type="button" class="swatch" style="--tone:${hex}" data-action="swatch" data-id="${hex}" title="${name}" aria-label="${name}" aria-pressed="${hex===color.toLowerCase()}"></button>`).join('')}
    ${input('自定义','style:color',color,{type:'color'})}</fieldset>`;
}
function internshipPanel(r) {
  const items=r.internships||[];
  return (items.length?items.map((e,i)=>`<section class="editor-group" data-internship="${esc(e.id)}"><div class="section-head"><h3>实习 ${i+1}</h3><div class="actions">${button('移除','internship-remove',{id:e.id,kind:'text'})}</div></div>
    <div class="form-grid">${input('单位或组织','internship:'+e.id+':organization',e.organization||'')}${input('岗位或角色','internship:'+e.id+':role',e.role||'')}</div>
    <div class="form-grid">${input('开始时间','internship:'+e.id+':start',e.start||'',{placeholder:'例如 2025.09'})}${input('结束时间','internship:'+e.id+':end',e.end||'',{placeholder:'例如 2026.06 或 至今'})}</div>
    ${input('工作内容与成果','internship:'+e.id+':text',e.text,{area:true})}
    ${e.sourceFile||e.sourceQuote?`<details><summary>查看来源</summary>${e.sourceFile?`<p class="source-file">来源：${esc(e.sourceFile)}</p>`:''}${e.sourceQuote?`<p class="raw-text">${esc(e.sourceQuote)}</p>`:''}</details>`:''}
  </section>`).join(''):'<p class="muted">还没有实习经历。可以添加多段实习，每段单独填写单位、岗位和时间。</p>')+
  `<div class="actions">${button('添加实习','internship-add',{kind:'outline',symbol:'plus'})}</div>`;
}
function stringListPanel(r,key,label,placeholder) {
  const items=r[key]||[];
  return `<div class="string-list">${items.length?items.map((item,index)=>`<div class="compact-edit-row"><label class="field"><span>${label} ${index+1}</span><input data-bind="${key==='skills'?'skill':'award'}:${index}:text" value="${esc(item)}" placeholder="${esc(placeholder)}"></label>${button('移除',key==='skills'?'skill-remove':'award-remove',{id:String(index),kind:'text'})}</div>`).join(''):`<p class="muted">还没有${label}。可以添加多条，每条单独填写。</p>`}</div>
    <div class="actions">${button('添加'+label,key==='skills'?'skill-add':'award-add',{kind:'outline',symbol:'plus'})}</div>`;
}
function customPanel(r) {
  const items=r.customSections||[];
  return (items.length?items.map((item,i)=>`<section class="editor-group" data-custom="${esc(item.id)}"><div class="section-head"><h3>自定义模块 ${i+1}</h3><div class="actions">${button('移除','custom-remove',{id:item.id,kind:'text'})}</div></div>
    ${input('模块标题','custom:'+item.id+':title',item.title,{placeholder:'例如 科研成果、志愿服务'})}
    ${input('模块内容','custom:'+item.id+':text',item.text,{area:true})}
  </section>`).join(''):'<p class="muted">还没有自定义模块。可以将证书、作品集或其他补充内容命名为自己的模块。</p>')+
  `<div class="actions">${button('添加自定义模块','custom-add',{kind:'outline',symbol:'plus'})}</div>`;
}
export function editorView(r,panel,undo,allTemplates,redo) {
  let content;
  if (panel==='profile') content=input('简历名称','draft:name',r.name)+
    ['name','contact','target','links'].map(key=>input(profileLabel(key,r.profile),'ep:'+key,r.profile[key],{
      placeholder:{contact:'邮箱或手机号',target:'例如 产品实习',links:'作品集或项目网址'}[key]
    })).join('')+
    `<div class="education-link"><div><h3>教育背景</h3><p>${esc([r.profile.school,r.profile.major,r.profile.grade].filter(Boolean).join(' · ') || '学校、专业和毕业时间')}</p></div>${button('编辑','panel',{id:'education',symbol:'pencil',kind:'text'})}</div>`;
  if (panel==='entries') content=r.entries.map((e,i)=>`<section class="editor-group" data-entry="${esc(e.id)}"><div class="section-head"><h3>经历 ${i+1}</h3><div class="actions">${button('上移','entry-up',{id:e.id,kind:'text',disabled:i===0})}${button('下移','entry-down',{id:e.id,kind:'text',disabled:i===r.entries.length-1})}${button('移除','entry-remove',{id:e.id,kind:'text'})}</div></div>
    ${input('经历名称','entry:'+e.id+':title',e.title)}
    <div class="form-grid">${input('单位或组织','entry:'+e.id+':organization',e.organization||'')}${input('角色','entry:'+e.id+':role',e.role||'')}</div>
    <div class="form-grid">${input('开始时间','entry:'+e.id+':start',e.start||'',{placeholder:'例如 2025.09'})}${input('结束时间','entry:'+e.id+':end',e.end||'',{placeholder:'例如 2026.06 或 至今'})}</div>
    ${input('简历正文','entry:'+e.id+':text',e.text,{area:true})}
    ${e.raw||e.sourceFile?`<details><summary>查看原话与来源</summary>${e.sourceFile?`<p class="source-file">来源：${esc(e.sourceFile)}</p>`:''}${e.raw?`<p class="raw-text">${esc(e.raw)}</p>`:''}</details>`:''}
    ${!e.confirmed?button('确认此段内容','entry-confirm',{id:e.id,kind:'outline'}):''}</section>`).join('')+`<div class="actions">${button('添加条目','entry-add',{kind:'outline',symbol:'plus'})}${button('从资料库选','reuse',{kind:'text'})}</div>`;
  if (panel==='education') content=['school','major','grade'].map(key=>input(fields[key],'ep:'+key,r.profile[key])).join('');
  if (panel==='internship') content=internshipPanel(r);
  if (panel==='skills') content=stringListPanel(r,'skills','技能','例如 Figma、用户研究、数据分析');
  if (panel==='awards') content=stringListPanel(r,'awards','证书/奖项','例如 英语六级、校级一等奖学金');
  if (panel==='custom') content=customPanel(r);
  if (panel==='summary') content=input('个人简介','draft:summary',r.summary,{area:true,placeholder:'用两三句话介绍求职方向，以及能说明你适合这个岗位的项目。'})+'<p class="muted">留空时，简历中会自动隐藏这一栏。</p>';
  if (panel==='layout') content=`${input('模板','template',r.template,{options:Object.fromEntries(allTemplates.map(t=>[t.id,t.name]))})}<div class="form-grid">
    ${input('正文字号','style:size',r.style.size,{type:'number',min:10,max:22})}${input('行距倍数','style:leading',r.style.leading,{type:'number',min:1.15,max:2.2,step:0.05})}</div>${colorChoices(r.style.color)}
    <h3>模块顺序与可见性</h3>${r.order.map((key,i)=>`<div class="module-row"><label><input type="checkbox" data-bind="visible:${key}" ${r.hidden.includes(key)?'':'checked'}>${sections[key]}</label><div class="actions">${button('上移','section-up',{id:key,kind:'text',disabled:!i})}${button('下移','section-down',{id:key,kind:'text',disabled:i===r.order.length-1})}</div></div>`).join('')}`;
  if (panel==='shapes') content=`<div class="shape-tools">${Object.entries(shapeTypes).map(([key,label])=>button(label,'shape-add',{id:key,kind:'outline',symbol:'plus'})).join('')}</div><p class="muted">可拖动预览中的图形，也可在下方输入位置和尺寸。</p>${r.shapes.map((s,i)=>`<details class="shape-detail" id="shape-${s.id}"><summary>图形 ${i+1} · ${shapeTypes[s.type]}</summary><div class="form-grid">${Object.entries({page:['页码',1,200],x:['横向位置',-794,1588],y:['纵向位置',-1122,2244],w:['宽度',1,794],h:['高度',1,1122]}).map(([key,[label,min,max]])=>input(label,'shape:'+s.id+':'+key,s[key],{type:'number',min,max})).join('')}</div>
    ${s.type==='text'?input('文字','shape:'+s.id+':text',s.text,{area:true,max:1000}):''}<div class="actions wrap">${[['left','左对齐'],['center','水平居中'],['right','右对齐'],['down','下移一层'],['up','上移一层'],['remove','移除']].map(([key,label])=>button(label,'shape-'+key,{id:s.id,kind:'text'})).join('')}</div></details>`).join('')}`;
  return `<div class="editor-heading"><div><a class="text-link" href="#resumes">${icon('back',16)}简历</a><h1 id="draft-heading">${esc(r.name || '未命名简历')}</h1></div>
    <div class="actions wrap">${button('撤销','undo',{symbol:'undo',kind:'outline',disabled:!undo})}${button('重做','redo',{symbol:'redo',kind:'outline',disabled:!redo})}${button('岗位匹配','jd-match',{id:r.id,symbol:'target',kind:'outline'})}${button('版本记录','history',{symbol:'history',kind:'outline'})}${button('预览与下载','download',{symbol:'download',kind:'primary'})}</div></div>
    <div class="compact-jump" role="group" aria-label="编辑器视图"><button data-action="jump-edit" aria-pressed="true">${icon('pencil',16)}编辑内容</button><button data-action="jump-preview" aria-pressed="false">${icon('eye',16)}预览简历</button></div>
    <div class="editor-grid"><label class="compact-module">编辑模块<select id="compact-module">${Object.entries(panels).map(([key,label])=>`<option value="${key}" ${key===panel?'selected':''}>${label}</option>`).join('')}</select></label><nav class="module-nav" aria-label="简历模块">${Object.entries(panels).map(([key,label])=>`<button type="button" data-action="panel" data-id="${key}" aria-current="${key===panel?'true':'false'}">${label}</button>`).join('')}</nav>
    <section class="editing"><h2>${panels[panel]}</h2>${r.hidden.includes(panel)?`<div class="warning">此模块已隐藏。${button('显示模块','reveal',{kind:'text'})}</div>`:''}${content}</section>
    <section class="preview-panel"><div class="preview-toolbar"><h2>实时预览</h2><div class="actions"><button class="button text" data-action="fit-sheet" aria-pressed="false">整页</button>${button('－','zoom-out',{kind:'text'})}<button id="zoom-label" data-action="fit" title="恢复适合宽度">100%</button>${button('＋','zoom-in',{kind:'text'})}<span id="page-count"></span></div></div><div id="preview-warnings"></div><div class="preview-scroll" id="editor-preview"></div></section></div>`;
}
const providerOptions={deepseek:'DeepSeek', doubao:'豆包（火山方舟）', 'openai-compatible':'OpenAI 兼容服务', ollama:'本地 Ollama', custom:'自定义服务'};
const providerDefaults={
  deepseek:{baseUrl:'https://api.deepseek.com',model:'deepseek-chat'},
  doubao:{baseUrl:'https://ark.cn-beijing.volces.com/api/v3',model:''},
  'openai-compatible':{baseUrl:'https://api.openai.com/v1',model:'gpt-4o-mini'},
  ollama:{baseUrl:'http://127.0.0.1:11434/v1',model:'qwen2.5:7b'},
  custom:{baseUrl:'',model:''}
};
export function providerPreset(provider){return providerDefaults[provider]||providerDefaults.custom;}
export function settingsView(settings={},session={},returnJob=false) {
  const provider=settings.provider||'deepseek';
  const ready=Boolean(settings.ready||settings.configured);
  const usingPlatform=Boolean(settings.usingPlatform);
  return `<div class="settings-dialog">
    ${session.multi?`<section class="settings-section account-section"><div class="section-head"><h3>本地账号</h3><span class="status-pill">已登录</span></div>
      <p>${esc(session.user?.name||'本地用户')} <span class="muted">@${esc(session.user?.username||'')}</span></p>
      <p class="field-hint">这是这台电脑上的本地账号。简历和 API 设置按账号分开保存，不会上传到云端。</p>
      <div class="actions">${button('退出登录','logout',{kind:'outline'})}</div></section>`:''}
    <section class="settings-section">
      <div class="section-head"><h3>智能导入服务</h3><span class="status-pill ${ready?'ok':''}">${usingPlatform?'内置服务':ready?'已配置':'未配置'}</span></div>
      ${usingPlatform?`<p class="warning">当前没有保存自己的 API。导入文件夹时会使用管理员提供的默认服务：${esc(settings.platformName||'内置模型服务')}${settings.platformModel?'（'+esc(settings.platformModel)+'）':''}。填写并保存自己的 API 后将切换到自己的服务。</p>`:''}
      <p>使用你自己的 API Key。Key 只在本机服务端加密保存，不会写入浏览器存储，也不会显示完整内容。调用费用由你的服务商账户承担。</p>
      <div class="form-grid">
        <label class="field"><span>服务商</span><select id="model-provider">${Object.entries(providerOptions).map(([id,label])=>`<option value="${id}" ${id===provider?'selected':''}>${label}</option>`).join('')}</select></label>
        <label class="field"><span>模型名称</span><input id="model-name" value="${esc(settings.model||'')}" placeholder="${provider==='doubao'?'例如 你的方舟推理接入点 ID':provider==='ollama'?'例如 qwen2.5:7b':'例如 deepseek-chat'}" autocomplete="off"></label>
      </div>
      <p class="field-hint provider-hint" ${provider==='doubao'?'':'hidden'}>这里接入的是豆包/火山方舟官方 API，需要方舟 API Key 和模型或推理接入点 ID，不是豆包网页版免费聊天会话。</p>
      <label class="field"><span>API 地址</span><input id="model-base" value="${esc(settings.baseUrl||'')}" placeholder="https://api.example.com/v1" autocomplete="off"></label>
      <label class="field"><span>API Key</span><input id="model-key" type="password" value="" placeholder="${settings.hasKey?'已保存，留空表示保持不变':'填写你的 API Key'}" autocomplete="off"><span class="field-hint">${settings.hasKey?'已保存 Key（末尾 '+esc(settings.keyLast4||'')+'）。更改服务商或 API 地址后需要重新填写。':'仅本机地址（如 Ollama）可以留空。'}</span></label>
      <div class="actions wrap">${button(usingPlatform?'保存自己的 API':'保存设置','save-model-settings',{kind:'primary'})}${usingPlatform?button('测试当前内置服务','test-effective-model',{kind:'outline',symbol:'refresh'}):button('测试连接','test-model-settings',{kind:'outline',symbol:'refresh'})}${settings.hasKey?button('删除 Key','clear-model-key',{kind:'text'}):''}</div>
      <p id="model-feedback" class="field-feedback" role="status"></p>
      <p class="field-hint">任何本地文件内容在发送到你的 API 之前，都会先在应用内提示并经过你的确认。自定义 API 地址会收到你填写的 Key，请只使用你信任的服务。</p>
    </section>
    <section class="settings-section">
      <h3>本地数据</h3>
      <p>简历、经历、版本记录和上传文件保存在这台电脑的本地数据目录。换电脑或清理系统前，请先下载资料备份。</p>
      <div class="actions wrap">${button('下载资料备份','backup',{kind:'outline',symbol:'download'})}</div>
      <label class="field backup-restore"><span>恢复资料备份（会覆盖当前资料）</span><input id="backup-file" type="file" accept=".json,application/json"></label>
      <p class="field-hint">备份是 JSON 文件。恢复前会再次确认；此版本不会自动上传或同步到云端。</p>
    </section>
    ${returnJob?`<div class="dialog-actions">${button('返回导入任务','settings-return-import',{kind:'outline',symbol:'arrow'})}</div>`:''}
  </div>`;
}
export function importFolderDialog(settings={}) {
  const ready=Boolean(settings.ready||settings.configured);
  return `<div class="import-dialog">
    <p>选择一个本机文件夹或若干文件。应用会先在本机提取文字，扫描版 PDF 和图片会使用本地 OCR；完成本地解析后，会先展示来源和发送范围，只有你再次确认后才会调用模型 API 汇总成候选简历内容。确认之前不会写入任何现有简历。</p>
    ${!ready?`<p class="warning">尚未配置模型服务：本次只能在本机解析/OCR 文件，无法自动生成候选内容。你可以在设置中配置自己的 API Key。</p>`:''}
    <label class="field"><span>选择文件夹</span><input id="import-folder" type="file" webkitdirectory multiple></label>
    <label class="field"><span>或选择多个文件</span><input id="import-files" type="file" multiple accept=".pdf,.docx,.txt,.md,.markdown,.json,.csv,.png,.jpg,.jpeg,.webp,.gif,.bmp"></label>
    <div id="import-selection" class="import-selection"><p class="muted">尚未选择文件。支持文字型或扫描版 PDF、DOCX、TXT、Markdown、PNG/JPG/WebP；单个文件 8 MB 以内，一次最多 40 个文件。</p></div>
    <label class="field"><span>目标岗位（选填）</span><input id="import-target" placeholder="例如 产品实习、前端开发实习" maxlength="80"></label>
    <p class="field-hint">本次只上传你选择的文件。OCR 在本机运行，首次使用会准备语言模型；扫描版 PDF 每次最多识别前 8 页。可能包含隐私的原始文件会保存在本机导入任务中。</p>
    <div class="dialog-actions">${button('取消','close',{kind:'outline'})}${button('开始导入','import-start',{kind:'primary',symbol:'upload',disabled:true})}</div>
  </div>`;
}
const kindLabels={...types,internship:'实习经历'};
function importFilesSummary(job) {
  const files=job.result?.files||job.files||[];
  if (!files.length) return '';
  return `<details class="import-files"><summary>查看 ${files.length} 个文件的解析情况</summary>
    <ul class="file-result-list">${files.map(file=>`<li><span class="file-result-name">${esc(file.path||file.name)}</span><span class="file-result-meta">${file.status==='parsed'?`已解析 ${file.chars||0} 字`:(file.error||file.status||'未解析')}</span>${file.preview&&file.status==='parsed'?`<p class="file-preview">${esc(file.preview)}</p>`:''}</li>`).join('')}</ul></details>`;
}
function reviewItem(item,index) {
  return `<section class="import-item" data-import-item="${index}">
    <label class="import-item-check"><input type="checkbox" data-import-check="${index}" ${item.selected===false?'':'checked'}><span>采用这条经历</span></label>
    <div class="import-item-fields">
      <div class="form-grid"><label class="field"><span>经历名称</span><input data-import-field="${index}:title" value="${esc(item.title||'')}"></label><label class="field"><span>经历类别</span><span class="readonly-kind">${esc(kindLabels[item.kind]||types.personal)}</span></label></div>
      <div class="form-grid"><label class="field"><span>单位或组织</span><input data-import-field="${index}:organization" value="${esc(item.organization||'')}"></label><label class="field"><span>角色</span><input data-import-field="${index}:role" value="${esc(item.role||'')}"></label></div>
      <div class="form-grid"><label class="field"><span>开始时间</span><input data-import-field="${index}:start" value="${esc(item.start||'')}" placeholder="例如 2025.09"></label><label class="field"><span>结束时间</span><input data-import-field="${index}:end" value="${esc(item.end||'')}" placeholder="例如 2026.06"></label></div>
      <label class="field"><span>简历正文</span><textarea data-import-field="${index}:text" rows="4">${esc(item.text||'')}</textarea></label>
      ${item.file||item.evidence?`<details class="import-source"><summary>查看原文依据</summary>${item.file?`<p class="source-file">来源：${esc(item.file)}</p>`:''}${item.evidence?`<p class="raw-text">${esc(item.evidence)}</p>`:''}</details>`:''}
    </div>
  </section>`;
}
export function importJobView(job,settings={}) {
  const files=importFilesSummary(job);
  const status=job.status;
  if (['queued','extracting','summarizing'].includes(status)) {
    return `<div class="import-job"><div class="import-progress"><span>${esc(importStatusLabel(status))}</span><strong>${job.progress||0}%</strong></div><div class="progress-track"><span style="width:${Math.max(2,job.progress||0)}%"></span></div><p class="field-hint">${esc(job.stage||'正在处理')}。你可以关闭这个窗口，任务会在本机继续执行。</p>${files}<div class="dialog-actions">${button('关闭','close',{kind:'outline'})}${button('重新查询进度','import-reconnect',{kind:'outline',symbol:'refresh'})}</div></div>`;
  }
  if (status==='parsed') {
    const ready=Boolean(settings.ready||settings.configured);
    const provider=settings.usingPlatform?'管理员提供的默认服务':(providerOptions[settings.provider]||'自定义服务');
    const model=settings.usingPlatform?settings.platformModel:settings.model;
    const safety=ready
      ?`已完成本机解析，尚未把提取文本发送给模型。点击“确认调用模型汇总”后，${esc(provider)}${model?`（${esc(model)}）`:''}会收到这些文字，可能产生调用费用。`
      :'已在本机解析，还需要配置模型 API 才能汇总成简历候选内容。本机解析结果已保留，不会自动发送。';
    return `<div class="import-job"><p class="warning">已解析 ${job.files.filter(file=>file.status==='parsed').length} 个文件，共 ${job.totalChars} 字。${safety}</p>${files}<div class="dialog-actions">${button('关闭','close',{kind:'outline'})}${button(ready?'更换模型服务':'配置模型服务','import-configure',{kind:'outline'})}${ready?button('确认调用模型汇总','import-summarize',{kind:'primary',symbol:'sparkles'}):''}</div></div>`;
  }
  if (status==='failed') {
    return `<div class="import-job"><p class="warning">${esc(job.error||'导入失败，请重试。')}</p>${files}<div class="dialog-actions">${button('关闭','close',{kind:'outline'})}${button('重试','import-retry',{kind:'primary',symbol:'refresh'})}</div></div>`;
  }
  if (status!=='review'||!job.result?.candidate) {
    return `<div class="import-job"><p class="warning">任务状态异常，请稍后重新查看。</p>${files}<div class="dialog-actions">${button('关闭','close',{kind:'outline'})}</div></div>`;
  }
  const candidate=job.result.candidate;
  const profile=candidate.profile||{};
  const items=Array.isArray(candidate.items)?candidate.items:[];
  return `<div class="import-job import-review">
    <p class="margin-bottom">以下内容来自 ${job.files.filter(file=>file.status==='parsed').length} 个文件的模型汇总。请核对后选择要采用的经历，再生成简历草稿。生成后仍可在编辑器中修改。</p>
    ${candidate.warnings?.length?`<ul class="warning">${candidate.warnings.map(message=>`<li>${esc(message)}</li>`).join('')}</ul>`:''}
    ${files}
    <details class="import-profile" open><summary>基本信息（可修改）</summary><div class="form-grid">${[['name','姓名'],['contact','联系方式'],['target','求职方向'],['links','作品链接'],['school','学校'],['major','专业'],['grade','年级或毕业时间']].map(([key,label])=>`<label class="field"><span>${label}</span><input data-import-profile="${key}" value="${esc(profile[key]||'')}"></label>`).join('')}</div></details>
    <details class="import-profile" ${(candidate.skills?.length||candidate.awards?.length)?'open':''}><summary>技能与证书奖项（可修改）</summary>
      <label class="field"><span>技能（每行一项）</span><textarea id="import-skills" rows="3" placeholder="例如 Figma&#10;数据分析">${esc((candidate.skills||[]).join('\n'))}</textarea></label>
      <label class="field"><span>证书/奖项（每行一项）</span><textarea id="import-awards" rows="2" placeholder="例如 英语六级&#10;校级奖学金">${esc((candidate.awards||[]).join('\n'))}</textarea></label>
    </details>
    ${items.length?`<div class="import-items"><div class="section-head"><h3>候选经历</h3><span class="muted">共 ${items.length} 条，可逐条修改</span></div>${items.map(reviewItem).join('')}</div>`:'<p class="muted">模型没有找到可以写入简历的经历，但你仍然可以生成一份只包含基本资料的草稿。</p>'}
    <label class="field"><span>个人简介（可修改，留空则不写入）</span><textarea id="import-summary" rows="3">${esc(candidate.summary||'')}</textarea></label>
    <div class="dialog-actions">${button('关闭','close',{kind:'outline'})}${button('生成简历草稿','import-create',{kind:'primary',symbol:'arrow'})}</div>
  </div>`;
}
export function jobMatchView(drafts,selectedId,initialText=null) {
  const available=drafts.filter(draft=>!draft.archived);
  const selected=available.find(draft=>draft.id===selectedId)||available[0];
  if(!selected)return '<p class="muted">还没有正在编辑的简历。请先创建或打开一份简历。</p>';
  const match=selected.lastMatch;
  const stale=Boolean(match?.stale);
  const currentText=typeof initialText==='string'?initialText:(match?.text||'');
  const inputMatches=Boolean(match&&currentText.trim()===String(match.text||'').trim());
  const tags=list=>list.length?`<div class="match-tags">${list.map(term=>`<span>${esc(term)}</span>`).join('')}</div>`:'<p class="muted">暂无</p>';
  return `<div class="jd-dialog">
    <p>粘贴岗位描述，使用本地规则提取关键词，并与当前简历中可见的经历、技能和简介进行匹配。分析不调用外部 API，不会上传 JD 或简历。</p>
    <div class="form-grid">
      <label class="field"><span>分析对象</span><select id="jd-source">${available.map(draft=>`<option value="${esc(draft.id)}" ${draft.id===selected.id?'selected':''}>${esc(draft.name.trim()||'未命名简历')} · ${esc(draft.profile.target||'通用实习')}</option>`).join('')}</select></label>
      <div class="jd-target"><span>当前求职方向</span><strong>${esc(selected.profile.target||'未填写')}</strong></div>
    </div>
    <label class="field"><span>岗位描述</span><textarea id="jd-text" rows="7" maxlength="12000" placeholder="粘贴完整的岗位职责和任职要求。">${esc(currentText)}</textarea></label>
    ${match?.text&&currentText.trim()!==String(match.text).trim()?`<div class="actions"><span class="field-hint">这份简历还保存了上次分析的岗位描述。</span>${button('载入该简历上次 JD','jd-restore',{id:selected.id,kind:'text'})}</div>`:''}
    <div class="actions wrap">${button('开始分析','jd-analyze',{kind:'primary',symbol:'target'})}<span class="field-hint">本地关键词匹配分，不是招聘结果预测。</span></div>
    ${inputMatches?`<section class="match-result">
      ${stale?'<p class="warning">简历内容已修改，以下为上次分析的历史结果，需要重新分析。</p>':''}
      <div class="match-score"><strong>${match.score}</strong><div><h3>${esc(match.label)}${stale?'（已过期）':''}</h3><p>匹配 ${match.matched.length} 个关键词，缺少 ${match.missing.length} 个关键词</p></div></div>
      <div class="match-columns">
        <div><h3>已匹配</h3>${tags(match.matched)}</div>
        <div><h3>尚缺关键词</h3>${tags(match.missing)}</div>
      </div>
      ${match.missing.length?`<p class="field-hint">优先在经历、项目或技能中补充与你真实经历相关的缺口；没有做过的事情不要为了分数写入。</p>`:'<p class="field-hint">岗位描述中的主要关键词都已出现在当前简历中。建议继续检查经历是否有具体成果和分工。</p>'}
      <p class="field-hint">上次分析：${match.at?dateLabel(match.at):'刚刚'}。修改简历后请重新分析，评分不会自动更新。</p>
    </section>`:`<section class="match-placeholder"><span>${icon('target',28)}</span><strong>${currentText.trim()?'岗位描述已修改，点击开始分析生成新结果':'粘贴一份岗位描述开始分析'}</strong><p>你会看到匹配分、已具备的关键词和值得补充的关键词。</p></section>`}
    <div class="dialog-actions">${button('关闭','close',{kind:'outline'})}</div>
  </div>`;
}
