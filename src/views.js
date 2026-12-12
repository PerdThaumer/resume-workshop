import {examples, fields, types, sections, dateLabel} from './model.js';
import {icon, button, input, esc} from './ui.js';

export const tabs={home:['我的简历','home'],library:['经历资料','folder'],templates:['模板中心','grid']};
export function shell(page,content) {
  const active=Object.keys(tabs).includes(page)?page:'home';
  return `<div class="app-shell"><aside class="sidebar"><a class="brand" href="#home"><span>${icon('logo',23)}</span>简历工坊</a>
    <nav aria-label="主导航">${Object.entries(tabs).map(([key,[label,symbol]])=>`<a href="#${key}" ${key===active?'aria-current="page"':''}>${icon(symbol)}${label}</a>`).join('')}</nav>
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
    [r.name,r.profile.target,r.profile.name].some(value=>value.toLowerCase().includes(term)));
  results.sort((a,b)=>sort==='name'?a.name.localeCompare(b.name,'zh-CN'):b.updated.localeCompare(a.updated));
  if(!results.length)return `<p class="empty-record">${term?'找不到匹配的简历，请更换关键词。':archived?'还没有归档的简历。':'所有简历都已归档，可切换到归档列表恢复。'}</p>`;
  return results.map(r=>`<div class="record">
    <span class="record-icon">${icon('logo',22)}</span>
    <div class="grow"><strong>${esc(r.name.trim() || '未命名简历')}</strong>
    <small>${esc(r.profile.target || '通用实习')}　${dateLabel(r.updated)} 更新</small></div>
    <div class="actions">${archived?button('恢复到列表','unarchive',{id:r.id,kind:'outline'}):
      button('归档','archive',{id:r.id,kind:'text'})+button('复制','copy',{id:r.id,symbol:'copy',kind:'text'})+button('编辑','open',{id:r.id,symbol:'arrow',kind:'outline'})}</div></div>`).join('');
}

function experienceStarters(){
  return `<section class="dash-section starters"><div class="section-head">
    <h2>从哪段经历写起？</h2><a href="#templates" class="text-link">浏览模板 ${icon('arrow',16)}</a></div>
    ${categoryGrid('start-type')}</section>`;
}
function showcase(templates){
  return `<div class="hero-visual" role="group" aria-label="比较简历版式">
    <div class="paper-deck">
      ${templates.map((t,i)=>`<button class="deck-page ${i?'':'sample-stage'}" data-slot="${['center','left','right'][i]}" data-action="${i?'sample-layout':'template-preview'}" data-id="${t.id}" aria-label="${i?'切换到':'放大'}${t.name}">
        <span class="template-sheet sample-${t.layout}" aria-hidden="true"></span></button>`).join('')}
      <button class="source-note" hidden data-action="sample-layout" data-id="clean">
        <strong>林知夏的课程作业</strong>
        <blockquote>我们做了个校园二手交易小程序。我整理了访谈记录，梳理了怎么发布闲置物品，还画了商品详情页和交易页面，做成了交互原型。</blockquote>
        <span>查看整理结果 ${icon('arrow',16)}</span></button>
    </div>
    <div class="sample-controls"><button data-action="sample-source" aria-pressed="false">经历原话</button>
      ${templates.map((t,i)=>`<button data-action="sample-layout" data-id="${t.id}" aria-pressed="${i===0}">${t.name}</button>`).join('')}
    </div></div>`;
}
export function home(data,templates,filter) {
  const returning=data.drafts.length>0;
  const latest=data.drafts.filter(r=>!r.archived).sort((a,b)=>b.updated.localeCompare(a.updated))[0];
  const create=button(data.wizard?'继续填写经历':'从经历生成','start',{kind:'primary',symbol:'arrow'});
  const blank=button('新建空白简历','blank',{kind:'outline',symbol:'plus'});
  const intro=`<section class="hero"><div class="hero-copy">
    <h1>把校园经历，<em>写进简历。</em></h1>
    <p>${data.wizard?'已填写到「'+stepNames[data.wizard.step]+'」，可以从这里继续。':'写下你做过的事，<wbr>整理成一份可编辑的简历。'}</p>
    <div class="actions">${create}${blank}</div></div>
    ${showcase(templates.slice(0,3))}</section>`;
  const recent=latest?`<section class="recent-feature"><div class="recent-copy">
    <p>上次编辑于 <time datetime="${esc(latest.updated)}">${dateLabel(latest.updated)}</time></p>
    <h1>${esc(latest.name.trim() || '未命名简历')}</h1>
    <div class="recent-meta">${esc(latest.style.name)}<span>·</span>${latest.entries.length} 段校园经历</div>
    ${button('继续编辑','open',{id:latest.id,kind:'primary',symbol:'arrow'})}
    </div><button class="recent-paper" data-action="open" data-id="${esc(latest.id)}" aria-label="继续编辑最近的简历"><span class="recent-sheet" aria-hidden="true"></span></button></section>`:'';
  const records=`<section class="drafts">${recent}<div class="collection-heading section-head"><h2>我的简历</h2>
    <div class="actions">${blank}${create}</div></div>
    <div class="draft-tools">
      <div class="actions">${['全部简历','已归档'].map((label,i)=>`<button class="filter-tab" data-action="filter" data-id="${i}" aria-pressed="${filter.archived===Boolean(i)}">${label} (${data.drafts.filter(r=>Boolean(r.archived)===Boolean(i)).length})</button>`).join('')}</div>
      <input type="search" id="draft-search" aria-label="搜索简历" placeholder="搜索名称、岗位或姓名" value="${esc(filter.query)}">
      <select aria-label="简历排序" id="draft-sort"><option value="recent">最近更新</option><option value="name" ${filter.sort==='name'?'selected':''}>名称排序</option></select>
    </div>
    <div id="draft-list" class="record-list" aria-live="polite">${draftRows(data.drafts,filter.query,filter.archived,filter.sort)}</div></section>`;
  return `<div class="dashboard">${returning?records:intro}
    ${!returning && !data.wizard?experienceStarters():''}</div>`;
}
function draftPicker(drafts,selected){
  const available=drafts.filter(r=>!r.archived);
  if(!available.length)return '';
  return `<label class="draft-picker">预览内容<select id="template-source">
    <option value="">示例简历</option>
    ${available.map(r=>`<option value="${esc(r.id)}" ${r.id===selected?'selected':''}>${esc(r.name.trim() || '未命名简历')} · ${dateLabel(r.updated)}</option>`).join('')}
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
    <small>${used.length?'已用于 '+esc(used.join('、')):'尚未用于简历'}</small></div>${button('编辑资料','library-edit',{id:item.id,kind:'outline',symbol:'pencil'})}</article>`;
  }).join('');
}
export function libraryView(items,drafts,filter) {
  return `<div class="standard library"><div class="section-head page-heading"><div><h1>经历资料</h1><p>经历只需记录一次，就能用在多份简历中。</p></div>${button('添加经历','library-new',{kind:'primary',symbol:'plus'})}</div>
  ${items.length?`<div class="library-workspace"><nav class="library-index" aria-label="按经历类别筛选">${Object.entries({'':'全部经历',...types}).map(([key,label])=>
    `<button data-action="library-type" data-id="${key}" aria-pressed="${filter.type===key}"><span>${label}</span><small>${key?items.filter(item=>item.type===key).length:items.length}</small></button>`).join('')}</nav>
    <div class="library-results"><input type="search" id="library-search" aria-label="搜索经历资料" placeholder="搜索经历、分工或工具" value="${esc(filter.query)}"><div id="library-list" aria-live="polite">${libraryRows(items,drafts,filter)}</div></div></div>`:
    libraryStarters()}</div>`;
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
export function editorView(r,panel,undo,allTemplates,redo) {
  let content;
  if (panel==='profile') content=input('简历名称','draft:name',r.name)+
    ['name','contact','target','links'].map(key=>input(profileLabel(key,r.profile),'ep:'+key,r.profile[key],{
      placeholder:{contact:'邮箱或手机号',target:'例如 产品实习',links:'作品集或项目网址'}[key]
    })).join('')+
    `<div class="education-link"><div><h3>教育背景</h3><p>${esc([r.profile.school,r.profile.major,r.profile.grade].filter(Boolean).join(' · ') || '学校、专业和毕业时间')}</p></div>${button('编辑','panel',{id:'education',symbol:'pencil',kind:'text'})}</div>`;
  if (panel==='entries') content=r.entries.map((e,i)=>`<section class="editor-group" data-entry="${esc(e.id)}"><div class="section-head"><h3>经历 ${i+1}</h3><div class="actions">${button('上移','entry-up',{id:e.id,kind:'text',disabled:i===0})}${button('下移','entry-down',{id:e.id,kind:'text',disabled:i===r.entries.length-1})}${button('移除','entry-remove',{id:e.id,kind:'text'})}</div></div>
    ${input('经历名称','entry:'+e.id+':title',e.title)}${input('简历正文','entry:'+e.id+':text',e.text,{area:true})}
    ${e.raw?`<details><summary>查看原话</summary><p class="raw-text">${esc(e.raw)}</p></details>`:''}
    ${!e.confirmed?button('确认此段内容','entry-confirm',{id:e.id,kind:'outline'}):''}</section>`).join('')+`<div class="actions">${button('添加条目','entry-add',{kind:'outline',symbol:'plus'})}${button('从资料库选','reuse',{kind:'text'})}</div>`;
  if (panel==='education') content=['school','major','grade'].map(key=>input(fields[key],'ep:'+key,r.profile[key])).join('');
  if (panel==='internship' || panel==='summary') content=input(panel==='internship'?'单位、岗位与工作内容':'个人简介','draft:'+panel,r[panel],{area:true,placeholder:panel==='internship'?'按时间写下实习单位、个人职责和实际成果。':'用两三句话介绍求职方向，以及能说明你适合这个岗位的项目。'})+'<p class="muted">留空时，简历中会自动隐藏这一栏。</p>';
  if (panel==='layout') content=`${input('模板','template',r.template,{options:Object.fromEntries(allTemplates.map(t=>[t.id,t.name]))})}<div class="form-grid">
    ${input('正文字号','style:size',r.style.size,{type:'number',min:10,max:22})}${input('行距倍数','style:leading',r.style.leading,{type:'number',min:1.15,max:2.2,step:0.05})}</div>${colorChoices(r.style.color)}
    <h3>模块顺序与可见性</h3>${r.order.map((key,i)=>`<div class="module-row"><label><input type="checkbox" data-bind="visible:${key}" ${r.hidden.includes(key)?'':'checked'}>${sections[key]}</label><div class="actions">${button('上移','section-up',{id:key,kind:'text',disabled:!i})}${button('下移','section-down',{id:key,kind:'text',disabled:i===r.order.length-1})}</div></div>`).join('')}`;
  if (panel==='shapes') content=`<div class="shape-tools">${Object.entries(shapeTypes).map(([key,label])=>button(label,'shape-add',{id:key,kind:'outline',symbol:'plus'})).join('')}</div><p class="muted">可拖动预览中的图形，也可在下方输入位置和尺寸。</p>${r.shapes.map((s,i)=>`<details class="shape-detail" id="shape-${s.id}"><summary>图形 ${i+1} · ${shapeTypes[s.type]}</summary><div class="form-grid">${Object.entries({page:['页码',1,200],x:['横向位置',-794,1588],y:['纵向位置',-1122,2244],w:['宽度',1,794],h:['高度',1,1122]}).map(([key,[label,min,max]])=>input(label,'shape:'+s.id+':'+key,s[key],{type:'number',min,max})).join('')}</div>
    ${s.type==='text'?input('文字','shape:'+s.id+':text',s.text,{area:true,max:1000}):''}<div class="actions wrap">${[['left','左对齐'],['center','水平居中'],['right','右对齐'],['down','下移一层'],['up','上移一层'],['remove','移除']].map(([key,label])=>button(label,'shape-'+key,{id:s.id,kind:'text'})).join('')}</div></details>`).join('')}`;
  return `<div class="editor-heading"><div><a class="text-link" href="#home">${icon('back',16)}我的简历</a><h1 id="draft-heading">${esc(r.name || '未命名简历')}</h1></div>
    <div class="actions wrap">${button('撤销','undo',{symbol:'undo',kind:'outline',disabled:!undo})}${button('重做','redo',{symbol:'redo',kind:'outline',disabled:!redo})}${button('版本记录','history',{symbol:'history',kind:'outline'})}${button('预览与下载','download',{symbol:'download',kind:'primary'})}</div></div>
    <div class="compact-jump" role="group" aria-label="编辑器视图"><button data-action="jump-edit" aria-pressed="true">${icon('pencil',16)}编辑内容</button><button data-action="jump-preview" aria-pressed="false">${icon('eye',16)}预览简历</button></div>
    <div class="editor-grid"><label class="compact-module">编辑模块<select id="compact-module">${Object.entries(panels).map(([key,label])=>`<option value="${key}" ${key===panel?'selected':''}>${label}</option>`).join('')}</select></label><nav class="module-nav" aria-label="简历模块">${Object.entries(panels).map(([key,label])=>`<button type="button" data-action="panel" data-id="${key}" aria-current="${key===panel?'true':'false'}">${label}</button>`).join('')}</nav>
    <section class="editing"><h2>${panels[panel]}</h2>${r.hidden.includes(panel)?`<div class="warning">此模块已隐藏。${button('显示模块','reveal',{kind:'text'})}</div>`:''}${content}</section>
    <section class="preview-panel"><div class="preview-toolbar"><h2>实时预览</h2><div class="actions"><button class="button text" data-action="fit-sheet" aria-pressed="false">整页</button>${button('－','zoom-out',{kind:'text'})}<button id="zoom-label" data-action="fit" title="恢复适合宽度">100%</button>${button('＋','zoom-in',{kind:'text'})}<span id="page-count"></span></div></div><div id="preview-warnings"></div><div class="preview-scroll" id="editor-preview"></div></section></div>`;
}
