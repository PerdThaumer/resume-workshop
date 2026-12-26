import {differences,materialItems,destination,destinations,examples, fields, types, starterTypes, groups, pendingEntries, reachable, sections, dateLabel, organize} from './model.js';
import {icon, button, input, esc} from './ui.js';

import {paginate,showPages,hasPreviewContent} from './preview.js';

export const tabs={home:['我的简历','home'],library:['资料库','folder'],templates:['模板中心','grid']};
function mark(){
  return '<svg class="workshop-mark" aria-hidden="true" viewBox="0 0 40 40" fill="currentColor"><path d="M1 12 11 6v27L1 38zM15 7 25 2v26l-10 6zM29 8l10-5v25l-10 6z"/></svg>';
}
export function shell(page,content) {
  const active=Object.keys(tabs).includes(page)?page:'home';
  return `<div class="app-shell"><aside class="sidebar"><a class="brand" href="#home">${mark()}简历工坊</a>
    <nav aria-label="主导航">${Object.entries(tabs).map(([key,[label,symbol]])=>`<a href="#${key}" ${key===active?'aria-current="page"':''}>${icon(symbol)}${label}</a>`).join('')}</nav>
    <div class="user-tools"><button data-tool="account">登录</button></div></aside>
    <main id="main-content" tabindex="-1" class="main ${page==='editor'?'workspace-editor':''}">${content}</main></div>`;
}

function templateCard(item) {
  return `<button class="template-card" type="button" data-action="template-preview" data-id="${esc(item.id)}">
    <span class="thumb-art thumb-${item.layout}" aria-hidden="true"><span class="template-sheet"></span></span>
    <span class="template-title">${esc(item.name)}<small class="sheet-count"></small>${icon('arrow',16)}</span>
    <span class="template-description">${esc(item.detail)}</span></button>`;
}

function experienceStarters(resuming){
  return `<section class="starters"><div class="section-head"><h2>${resuming?'为这份简历添加经历':'从经历开始'}</h2></div>
    <div class="actions wrap">${Object.entries(starterTypes).map(([key,label])=>`<button data-action="start-type" data-id="${key}">${categoryArt(key)}<span><strong>${label}</strong><small>${categoryHints[key]}</small></span>${icon('arrow',17)}</button>`).join('')}</div></section>`;
}
function showcase(templates){
  return `<div class="hero-visual" role="group" aria-label="比较简历版式">
    <div class="paper-deck">
      <div class="folder-sheets">
      ${templates.map((t,i)=>`<button class="deck-page ${i?'':'sample-stage'}" data-slot="${['center','left','right'][i]}" data-action="${i?'sample-layout':'template-preview'}" data-id="${t.id}" aria-label="${i?'切换到':'放大'}${t.name}">
        <span class="template-sheet sample-${t.layout}" aria-hidden="true"></span></button>`).join('')}
      </div>
      <button class="source-note" hidden data-action="sample-layout" data-id="clean">
        <strong>林知夏的课程作业</strong>
        <blockquote>我们做了个校园二手交易小程序。我整理了访谈记录，梳理了怎么发布闲置物品，还画了商品详情页和交易页面，做成了交互原型。</blockquote>
        <span>查看整理结果 ${icon('arrow',16)}</span></button>
      <button type="button" class="deck-caption" data-action="expand-sample" aria-label="放大预览简历示例">
        <svg class="folder-face" aria-hidden="true" viewBox="0 0 500 140" preserveAspectRatio="none">
          <path d="M0 14Q0 0 14 0H147C163 0 165 21 184 21H486Q500 21 500 35L494 120Q493 140 473 140H27Q7 140 6 120Z"/>
        </svg>
        ${mark()}<span>预览示例 ${icon('expand',16)}</span>
      </button>
    </div>
    <div class="sample-controls"><button data-action="sample-source" aria-pressed="false">经历原话</button>
      ${templates.map((t,i)=>`<button data-action="sample-layout" data-id="${t.id}" aria-pressed="${i===0}">${t.name}</button>`).join('')}
    </div></div>`;
}
export function creation(data,templates){
  const interview=`<button data-tool="interview">${icon('chat',23)}<span><strong>AI 带我写</strong><small>边聊边生成初稿，需自备 API Key</small></span>${icon('arrow')}</button>`;
  const guided=`<button data-action="start">${icon('pencil',21)}<span><strong>${data.wizard?'继续填写':'分步填写'}</strong><small>${data.wizard?'回到「'+stepNames[data.wizard.step]+'」':'不需要密钥，按提示整理经历'}</small></span>${icon('arrow')}</button>`;
  const intro=`<section class="hero"><div class="hero-copy">
    <h1>${data.wizard?'继续写简历':'新建简历'}</h1>
    <p>${data.wizard?'<span class="progress-track">'+stepNames.map((name,i)=>'<span '+(i===data.wizard.step?'aria-current="step"':'')+' class="'+(i<data.wizard.step?'past':'')+'">'+(i<data.wizard.step&&!(i===2&&data.wizard.skipQuestions)?'<button data-action="resume-step" data-id="'+i+'">'+name+'</button>':name)+'</span>').join('')+'</span>':'选一种写法，随时可以调整内容和版式。'}</p>
    <div class="actions creation">
      ${data.wizard?guided+interview:interview+guided}
      <button data-action="blank">${icon('plus',23)}<span><strong>空白简历</strong><small>直接进入编辑器，自由排版</small></span>${icon('arrow')}</button>
    </div></div>
    ${showcase(templates.slice(0,3))}${experienceStarters(Boolean(data.wizard))}</section>`;
  return `<div class="dashboard">${intro}</div>`;
}
function draftPicker(drafts,selected){
  const available=drafts.filter(r=>!r.archived);
  if(!available.length)return '';
  return `<label class="draft-picker">预览内容<select id="template-source">
    <option value="">示例简历</option>
    ${available.map(r=>`<option value="${esc(r.id)}" ${r.id===selected?'selected':''}>${hasPreviewContent(r)?'':'空稿用示例预览 · '}${esc(r.name.trim() || '未命名简历')} · ${dateLabel(r.updated)}</option>`).join('')}
  </select></label>`;
}
export function templateCenter(templates,drafts,selected,group,custom) {
  const groups={general:'通用模板',special:'职业模板',favorite:'我的收藏',recent:'最近使用',...(custom?{custom:'已导入'}:{})};
  return `<div class="standard templates"><div class="section-head page-heading"><div><h1>模板中心</h1><select id="template-group" aria-label="模板分组">${Object.entries(groups).map(([key,name])=>`<option value="${key}" ${key===group?'selected':''}>${name}</option>`).join('')}</select></div><div class="template-tools">${button('并排比较','compare-layouts',{kind:'outline',symbol:'layout'})}${button('上传模板或参考','import-template',{kind:'text',symbol:'upload'})}</div></div>
    ${draftPicker(drafts,selected)}
    <div class="template-grid">${templates.map(templateCard).join('')||'<p class="empty-record">这里还没有模板。打开通用或职业模板预览，可收藏或应用版式。</p>'}</div>
    <div class="compare-pages" hidden></div>
    </div>`;
}
export function templateToolbar(templates,selected,imported,favorite){
  return `<div class="template-toolbar">
    ${imported?'':`<div class="compare-options" role="group" aria-label="比较版式">${templates.map(t=>
      `<button data-action="compare-option" data-id="${esc(t.id)}" aria-pressed="${t.id===selected}"><strong>${esc(t.name)}</strong><span>${esc(t.detail)}</span></button>`).join('')}</div>`}
    ${imported?'<strong>导入预览</strong>':`<select id="compare-layout" aria-label="切换预览版式">${templates.map(t=>`<option value="${esc(t.id)}" ${selected===t.id?'selected':''}>${esc(t.name)}</option>`).join('')}</select>`}
    ${imported?'':'<button type="button" data-action="favorite" aria-pressed="'+favorite+'">'+(favorite?'取消收藏':'收藏模板')+'</button>'}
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
  if(!starterTypes[type])return '<span class="category-art intern-art" aria-hidden="true">'+icon(type==='award'?'contest':type==='internship'?'internship':'folder',30)+'</span>';
  return `<span class="category-art" data-category="${esc(type)}" aria-hidden="true"></span>`;
}
const rewrites={research:'复核实验样本与记录，整理异常数据。',award:'校级设计大赛二等奖。',volunteer:'协助社区整理捐赠图书并登记流向。',other:'收集校友动态，编辑校友通讯。',
  internship:'归类客户反馈，汇总高频问题并向产品团队提交每周问题清单。',
  course:'负责校园二手交易原型的用户访谈和页面设计，围绕闲置物品的发布流程制作交互原型。',
  club:'撰写社团招新推文，整理报名名单，协同社团成员完成新生现场签到。',
  contest:'负责建模竞赛中的数据清洗，整理缺失值和重复记录，用图表展示模型结果。',
  personal:'开发个人记账网页，设计收支录入和分类统计页面，按类别汇总支出。'
};
function libraryStarters(){
  return `<section class="library-start"><h2>选择经历类型</h2>${categoryGrid('library-new')}</section>`;
}
export function materialDetail(item,drafts,type='course',targetId){
  if(!item)return `<h2>${types[type]}示例</h2><h3>原始记录</h3><p>${esc(examples[type])}</p>
    <h3>写入简历</h3><p>${esc(rewrites[type])}</p>
    <div class="example-tabs" role="group" aria-label="切换示例">${Object.keys(starterTypes).map(key=>`<button data-action="inspect-example" data-id="${key}" aria-pressed="${key===type}">${types[key]}</button>`).join('')}</div>`;
  const active=drafts.filter(d=>!d.archived);
  const linked=drafts.flatMap(d=>materialItems(d,item.id).map(({key,item:e})=>({d,e,key})));
  const organized=organize(item);
  const changed=organized.replace(/。$/,'')!==item.raw.trim().replace(/[。！？.!?；;]+$/,'');
  const metadata=[item.title&&item.title!==types[item.type]?types[item.type]:'',item.date,changed?'':item.role].filter(Boolean).join(' · ');
  return `<div class="material-body"><header><h2>${esc(item.title||types[item.type])}</h2>
    <details class="manage-menu"><summary aria-label="更多资料操作">${icon('more')}</summary><div>${button('删除经历','library-delete',{id:item.id,kind:'text delete-link'})}</div></details></header>
    ${metadata?`<p class="material-meta">${esc(metadata)}</p>`:''}
    <h3>${changed?'整理稿':'经历正文'}</h3><p>${esc(changed?organized:item.raw)}</p>
    ${evidence(item)}
    ${changed?`<details><summary>对照原始记录</summary><p>${esc(item.raw)}</p></details>`:''}
    ${linked.length?`<details class="linked-uses"><summary>查看关联简历与稿中表述（${linked.length} 段）</summary>${linked.map(({d,e,key})=>`<h3>${esc(d.name)} · ${esc(d.titles?.[key]||sections[key])}${d.archived?'（已归档）':''}</h3><p>${esc(e.text)}</p>`).join('')}</details>`:''}
    </div><div class="material-destination">
    ${active.length?input('目标简历','material-draft',targetId||active[0].id,{options:Object.fromEntries(active.map(d=>[d.id,d.name||'未命名简历']))}):''}
    ${input('加入栏目','material-section',destination(item),{options:destinations})}
    ${button(active.length?'在所选简历中使用':'用这段经历新建简历','use-material',{id:item.id,kind:'primary',symbol:'arrow'})}</div>`;
}
function categoryGrid(action){
  return `<div class="category-grid">${Object.entries(starterTypes).map(([type,label])=>
      `<button class="category-choice" data-action="${action}" data-id="${type}">
        ${categoryArt(type)}
        <span class="category-copy"><strong>${label}</strong><span>${categoryHints[type]}</span></span>
        ${icon('arrow',19)}
      </button>`).join('')}</div>`;
}
// Usage is counted once per linked draft, including archived copies.
function usageIndex(drafts){
  const index=new Map();
  for(const d of drafts){
    for(const {item} of materialItems(d)){
      if(!item.source)continue;
      if(!index.has(item.source))index.set(item.source,new Set());
      index.get(item.source).add(d);
    }
  }
  return index;
}
export function matchingItems(items,filter,drafts=[],index=usageIndex(drafts)){
  const query=filter.query.trim().toLowerCase();
  return items.filter(item=>{
    const count=index.get(item.id)?.size||0;
    if((filter.usage==='unused'&&count)||(filter.usage==='used'&&!count)||(filter.usage==='multi'&&count<2))return false;
    return (!filter.type||item.type===filter.type)&&[item.title,item.raw,item.role,item.tools,item.outcome,item.sourceFile]
      .some(value=>(value||'').toLowerCase().includes(query));
  });
}
export function libraryRows(items,drafts,filter){
  const index=usageIndex(drafts);
  const visible=matchingItems(items,filter,drafts,index);
  if(!visible.length)return '<p class="empty-record">没有符合条件的经历。</p>'+button('清空筛选','reset-library',{kind:'text'});
  return visible.map(item=>{
    const count=index.get(item.id)?.size||0;
    return `<article class="library-row"><button class="inspect-row" data-action="inspect-material" data-id="${esc(item.id)}" aria-pressed="${item===visible[0]}">
      ${categoryArt(item.type)}<span class="material-copy"><strong>${esc(item.title||types[item.type])}</strong>
      <span class="library-excerpt">${esc(item.raw)}</span>
      <small>${item.title&&item.title!==types[item.type]?esc(types[item.type])+' · ':''}${count?'已用于 '+count+' 份简历':'未使用'}</small></span></button>
      <button class="edit-material" data-action="library-edit" data-id="${esc(item.id)}" aria-label="编辑资料 · ${esc(item.title||types[item.type])}" title="编辑资料">${icon('pencil',16)}</button></article>`;
  }).join('');
}
function libraryBrowser(items,drafts,filter){
  const usage={'':'全部状态',unused:'未使用',used:'已使用',multi:'多份简历使用'};
  return `<div class="library-workspace"><nav class="library-index" aria-label="按经历类别筛选">${Object.entries({'':'全部经历',...types})
    .filter(([key])=>!key||key===filter.type||items.some(item=>item.type===key)).map(([key,label])=>
    `<button data-action="library-type" data-id="${key}" aria-pressed="${filter.type===key}"><span>${label}</span><small>${key?items.filter(item=>item.type===key).length:items.length}</small></button>`).join('')}</nav>
    <div class="library-results">${items.length>1?`<div class="library-find"><input type="search" id="library-search" aria-label="搜索经历资料" placeholder="搜索经历、分工或来源" value="${esc(filter.query)}">
      <select id="library-usage" aria-label="简历使用情况">${Object.entries(usage).map(([key,name])=>`<option value="${key}" ${key===filter.usage?'selected':''}>${name}</option>`).join('')}</select></div>`:''}
      <div id="library-list" aria-live="polite">${libraryRows(items,drafts,filter)}</div></div></div>`;
}
export function libraryView(items,drafts,filter,imports=false) {
  if(imports)return `<div class="standard library import-library"><div class="section-head page-heading"><div><h1>资料库</h1><p>查看文件处理进度，核对提取内容或打开生成的简历。</p></div></div>
    <section class="utilities import-history" aria-label="导入记录"><div class="job-list"></div></section></div>`;
  return `<div class="standard library"><div class="section-head page-heading"><div><h1>${tabs.library[0]}</h1>${items.length?'':'<p>经历只需记录一次，就能用在多份简历中。</p>'}</div>${items.length?button('添加经历','library-new',{kind:'primary',symbol:'plus'}):''}</div>
  <div class="library-split">${items.length?libraryBrowser(items,drafts,filter):libraryStarters()}<aside class="material-detail" aria-live="polite">${items.length?'':materialDetail(null,drafts)}</aside></div></div>`;
}
const titleExamples={research:'实验室研究',award:'设计大赛二等奖',volunteer:'社区志愿者',other:'校友通讯',internship:'产品助理实习',course:'校园二手交易原型',club:'社团招新',contest:'建模竞赛',personal:'记账网页'};
export function experienceFields(item,prefix,all=false) {
  return `<div class="form-grid">${input('经历类别',prefix+'type',item.type,{options:types})}${input('经历名称（选填）',prefix+'title',item.title,{placeholder:'例如 '+titleExamples[item.type]})}</div>
    ${all?input('时间（选填）',prefix+'date',item.date||'',{placeholder:'2025.03 – 2025.06'}):input('加入栏目',prefix+'destination',destination(item),{options:destinations})}
    ${input('用自己的话描述经历',prefix+'raw',item.raw,{area:true,max:7000,placeholder:'写下你负责的工作、采用的方法和实际结果'})}
    <details class="writing-example"><summary>查看写作示例</summary>
      <p>原话　<span>${esc(examples[item.type])}</span></p>
      <p>补充细节后　<span>${esc(rewrites[item.type])}</span></p></details>
    ${all?Object.entries({role:'个人分工',tools:'方法和工具',outcome:'实际产出'}).map(([key,label])=>input(label,prefix+key,item[key],{max:800})).join(''):''}`;
}
export const reviewSwitchLabel=review=>review.showingLatest?'查看我的修改':'查看新整理稿';
export function refreshExample(container,type){
  const [before,after]=container.querySelectorAll('.writing-example span');
  before.textContent=examples[type];
  after.textContent=rewrites[type];
  container.querySelector('[data-bind$=":title"]').placeholder='例如 '+titleExamples[type];
}
const stepNames=['基本资料','经历资料','补充问题','核对内容'];
function reviewChoices(id,choice){
  return `<fieldset class="review-choices"><legend>这段内容要写进简历吗？</legend>
    ${Object.entries({accept:'采用这段',skip:'暂不使用'}).map(([value,label])=>
      `<label><input type="radio" name="decision-${esc(id)}" data-bind="decision:${esc(id)}" value="${value}" ${choice===value?'checked':''}>${label}</label>`).join('')}
  </fieldset>`;
}
export function wizardView(w,hasLibrary) {
  const headings=['填写基本资料','记录相关经历','补充经历细节','核对整理结果'];
  const help=['本页都可以稍后填写。下载前需要姓名和联系方式。','先写一段就够。说说你们做了什么、你负责哪部分。','只补充你记得的细节，留空即可跳过。','对照原话检查每段文字。暂不使用的经历会保存在资料库。'];
  let content;
  if (w.step===0) content=`<div class="form-grid">${['name','contact','school','target','phone','city'].map(key=>input(fields[key],'p:'+key,w.profile[key],{placeholder:{contact:'邮箱或其他账号',target:'例如 产品实习'}[key]})).join('')}</div>
    <details class="optional-profile" ${w.profile.major||w.profile.grade||w.profile.links?'open':''}><summary>专业、成绩、主修课程与作品链接</summary>
    <div class="form-grid">${['major','degree','grade','gpa','rank','courses','links'].map(key=>input(fields[key],'p:'+key,w.profile[key])).join('')}</div></details>`;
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
  return `<div class="guided"><div class="standard wizard"><a class="text-link" href="#home">${icon('back',17)}返回我的简历</a><ol class="steps" aria-label="制作进度">${stepNames.map((step,i)=>`<li ${i===w.step?'aria-current="step"':''} class="${i<w.step?'done':''}"><span>${i+1}</span>${step}</li>`).join('')}</ol>
    <div class="page-heading"><h1>${headings[w.step]}</h1><p>${help[w.step]}</p>${w.step===3?'<output class="review-count" aria-live="polite"></output>':''}</div><div class="wizard-fields">${content}</div>
    <div class="wizard-footer">${w.step?button(w.step===1?'返回基本资料':'上一步','wizard-back',{kind:'outline'}):''}<div class="actions">${w.step===1||w.step===3?button('手动编辑','wizard-manual',{kind:'text'}):''}${button(['填写经历','补充细节','核对内容','生成初稿'][w.step],'wizard-next',{kind:'primary',symbol:'arrow'})}</div></div></div>
    <aside class="guide-proof"><h2>简历预览</h2><div class="preview-scroll" id="guide-preview"></div></aside></div>`;
}
export const panels={profile:'基本资料',...sections,layout:'版式设置',shapes:'绘图工具'};
export const panelIcons={projects:'folder',entries:'course',awards:'contest',summary:'logo',custom:'grid'};
export const shapeTypes={text:'文本框',rect:'矩形',line:'线条',image:'图片'};
const addLabels={contacts:'联系方式',education:'教育经历',internship:'实习',projects:'项目',awards:'奖项',skills:'技能或特长',certificates:'语言或证书',custom:'条目'};
const moduleGroups=[
  ['基础信息',['profile','education','summary']],
  ['经历',['internship','projects','entries']],
  ['能力与成果',['skills','awards','certificates','custom']],
  ['排版',['layout','shapes']]
];
export function moduleTotal(r,key){
  const rows=key==='entries'?r.entries:r.rows[key];
  return rows?.filter(item=>[item.title,item.role,item.text,item.date,item.link].some(v=>v?.trim())).length||0;
}
function moduleNavigation(r,panel){
  return moduleGroups.map(([title,keys])=>`<div role="group" aria-label="${title}"><h3>${title}</h3>${keys.map(key=>{
    const total=moduleTotal(r,key);
    return `<button type="button" data-action="panel" data-id="${key}" aria-current="${key===panel}">${icon(panelIcons[key]||key,17)}${panels[key]}${(key==='entries'||r.rows[key])&&key!=='education'&&key!=='internship'?'<small>'+(total||'')+'</small>':''}</button>`;
  }).join('')}</div>`).join('');
}
function evidence(item){
  return item.sourceFile||item.sourceQuote?`<details class="import-evidence"><summary>查看来源依据</summary><p>${esc(item.sourceFile||'')}</p><p class="raw-text">${esc(item.sourceQuote||'')}</p></details>`:'';
}
function entryHeading(item,index,count,label,kind){
  const id=esc(item.id);
  const order=(direction,disabled)=>`<button type="button" class="entry-icon" data-action="${kind}-${direction}" data-id="${id}" aria-label="${direction==='up'?'上移':'下移'}第 ${index+1} 条" ${disabled?'disabled':''}>${icon(direction,17)}</button>`;
  return `<div class="section-head entry-heading">
    ${count>1?`<span class="entry-grip" draggable="true" title="拖动排序" aria-hidden="true">${icon('grip',16)}</span>`:''}
    <h3><button type="button" data-action="fold-entry" aria-expanded="true">${icon('down',16)}<span>${label} ${index+1}</span>${item.confirmed===false?'<em>待核对</em>':''}<small>${esc([item.title,item.role,item.date].filter(Boolean).join(' · '))}</small></button></h3>
    <div class="actions">${count>1?order('up',index===0)+order('down',index===count-1):''}
    ${button('移除',kind+'-remove',{id:item.id,kind:'text'})}</div></div>`;
}
function rowsEditor(r,key){
  const items=r.rows[key];
  const fields=Object.entries(groups[key]);
  const example={contacts:'如 微信、GitHub',projects:'如 校园二手交易平台',skills:'如 数据分析',awards:'如 国家奖学金'};
  return items.map((item,i)=>`<section class="editor-group" data-entry="${esc(item.id)}">
    ${entryHeading(item,i,items.length,addLabels[key],'row')}
    ${evidence(item)}${fields.map(([field,label])=>input(label,'row:'+esc(item.id)+':'+field,item[field],{
      area:field==='text'&&key!=='contacts',placeholder:field==='title'?example[key]:field==='date'?'2025.09 – 2026.06':''
    })).join('')}${item.source?button('解除资料关联','detach-entry',{id:item.id,kind:'text'}):''}${item.confirmed===false?button('确认此段内容','entry-confirm',{id:item.id,kind:'outline'}):''}</section>`).join('')+
    (!items.length&&key!=='contacts'&&key!=='education'?'<p class="muted">可分别填写'+fields.map(([,label])=>label).join('、')+'，留空的内容会自动省略。</p>':'')+
    button('添加'+addLabels[key],'row-add',{id:key,kind:'outline',symbol:'plus'})+(destinations[key]?button('从资料库选','reuse',{kind:'text'}):'');
}
function profileLabel(key,r){
  return fields[key]+((key==='name'&&!r.profile.name.trim()||key==='contact'&&!reachable(r))?'（下载前填写）':'');
}
export function updateRequiredFields(container,r){
  for(const key of ['name','contact']){
    const label=container.querySelector('[data-bind="ep:'+key+'"]')?.closest('label').querySelector('span');
    if(label)label.textContent=profileLabel(key,r);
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
    '<div class="form-grid">'+['name','target','city','links'].map(key=>input(profileLabel(key,r),'ep:'+key,r.profile[key])).join('')+'</div>'+
    '<h3>联系方式</h3><div class="form-grid">'+input('主要联系类型','ep:contactType',r.profile.contactType,{options:{'':'自动识别','邮箱':'邮箱','电话':'电话','微信':'微信','QQ':'QQ'}})+
    input('电话','ep:phone',r.profile.phone)+ '</div>'+input(profileLabel('contact',r),'ep:contact',r.profile.contact,{placeholder:'邮箱或其他账号'})+
    rowsEditor(r,'contacts')+
    `<div class="education-link"><div><h3>教育背景</h3><p>${esc([r.profile.school,r.profile.major,r.profile.grade].filter(Boolean).join(' · ') || '学校、专业和毕业时间')}</p></div>${button('编辑','panel',{id:'education',symbol:'pencil',kind:'text'})}</div>`;
  if (panel==='entries') content=r.entries.map((e,i)=>`<section class="editor-group" data-entry="${esc(e.id)}">${entryHeading(e,i,r.entries.length,'经历','entry')}
    ${input('经历名称','entry:'+e.id+':title',e.title)}${e.date?input('时间','entry:'+e.id+':date',e.date):''}${input('简历正文','entry:'+e.id+':text',e.text,{area:true})}
    ${e.source?button('解除资料关联','detach-entry',{id:e.id,kind:'text'}):''}
    ${evidence(e)}${e.raw?`<details><summary>查看原话</summary><p class="raw-text">${esc(e.raw)}</p></details>`:''}
    ${!e.confirmed?button('确认此段内容','entry-confirm',{id:e.id,kind:'outline'}):''}</section>`).join('')+`<div class="actions">${button('添加条目','entry-add',{kind:'outline',symbol:'plus'})}${button('从资料库选','reuse',{kind:'text'})}</div>`;
  if (panel==='education') content=input('学校','ep:school',r.profile.school)+'<div class="form-grid">'+
    ['major','degree','gpa','rank'].map(key=>input(fields[key],'ep:'+key,r.profile[key],{placeholder:{gpa:'3.8 / 4.0',rank:'5 / 120'}[key]})).join('')+'</div>'+
    input(fields.grade,'ep:grade',r.profile.grade)+input('主修课程','ep:courses',r.profile.courses,{area:true,rows:2})+rowsEditor(r,panel);
  if (panel==='summary') content=input('个人简介','draft:summary',r.summary,{area:true,placeholder:'用两三句话介绍求职方向和相关经验。'});
  if (groups[panel] && panel!=='education') content=(panel==='internship'&&r.internship?input('已有实习描述','draft:internship',r.internship,{area:true}):'')+rowsEditor(r,panel);
  if (sections[panel]) {
    const rename=input('简历中的栏目名称','title:'+panel,r.titles[panel],{placeholder:sections[panel],max:32});
    content=panel==='custom'?rename+content:content+'<details class="optional-profile"><summary>更改栏目名称</summary>'+rename+'</details>';
  }
  if (panel==='layout') content=`${input('模板','template',r.template,{options:Object.fromEntries(allTemplates.map(t=>[t.id,t.name]))})}<div class="form-grid">
    ${input('正文字号','style:size',r.style.size,{type:'number',min:10,max:22})}${input('行距倍数','style:leading',r.style.leading,{type:'number',min:1.15,max:2.2,step:0.05})}</div>${colorChoices(r.style.color)}
    <h3>模块顺序与可见性</h3>${r.order.map((key,i)=>`<div class="module-row"><label><input type="checkbox" data-bind="visible:${key}" ${r.hidden.includes(key)?'':'checked'}>${esc(r.titles[key]?.trim() || sections[key])}</label><div class="actions">${button('上移','section-up',{id:key,kind:'text',disabled:!i})}${button('下移','section-down',{id:key,kind:'text',disabled:i===r.order.length-1})}</div></div>`).join('')}`;
  if (panel==='shapes') content=`<div class="shape-tools">${Object.entries(shapeTypes).map(([key,label])=>button(label,'shape-add',{id:key,kind:'outline',symbol:'plus'})).join('')}</div><p class="muted">可拖动预览中的图形，也可在下方输入位置和尺寸。</p>${r.shapes.map((s,i)=>`<details class="shape-detail" id="shape-${s.id}"><summary>图形 ${i+1} · ${shapeTypes[s.type]}</summary><div class="form-grid">${Object.entries({page:['页码',1,200],x:['横向位置',-794,1588],y:['纵向位置',-1122,2244],w:['宽度',1,794],h:['高度',1,1122]}).map(([key,[label,min,max]])=>input(label,'shape:'+s.id+':'+key,s[key],{type:'number',min,max})).join('')}</div>
    ${s.type==='text'?input('文字','shape:'+s.id+':text',s.text,{area:true,max:1000}):''}<div class="actions wrap">${[['left','左对齐'],['center','水平居中'],['right','右对齐'],['down','下移一层'],['up','上移一层'],['remove','移除']].map(([key,label])=>button(label,'shape-'+key,{id:s.id,kind:'text'})).join('')}</div></details>`).join('')}`;
  return `<div class="editor-heading"><div><a class="text-link" href="#home">${icon('back',16)}我的简历</a><h1 id="draft-heading">${esc(r.name || '未命名简历')}</h1><span class="save-state" role="status"></span></div>
    <div class="actions wrap">${button('撤销','undo',{symbol:'undo',kind:'text edit-icon',disabled:!undo})}${button('重做','redo',{symbol:'redo',kind:'text edit-icon',disabled:!redo})}${button('版本记录','history',{symbol:'history',kind:'text'})}<button class="button text" data-tool="interview">${icon('chat',17)}AI 修改</button>${button('检查与下载','download',{symbol:'download',kind:'primary'})}</div></div>
    <div class="compact-jump" role="group" aria-label="编辑器视图"><button data-action="jump-edit" aria-pressed="true">${icon('pencil',16)}编辑内容</button><button data-action="jump-preview" aria-pressed="false">${icon('eye',16)}预览简历</button></div>
    <div class="editor-grid"><label class="compact-module">编辑模块<select id="compact-module">${Object.entries(panels).map(([key,label])=>`<option value="${key}" ${key===panel?'selected':''}>${label}</option>`).join('')}</select></label><nav class="module-nav" aria-label="简历模块">${moduleNavigation(r,panel)}</nav>
    <section class="editing"><h2>${panels[panel]}</h2>${r.hidden.includes(panel)?`<div class="warning">此模块已隐藏。${button('显示模块','reveal',{kind:'text'})}</div>`:''}${content}</section>
    <section class="preview-panel"><div class="preview-toolbar"><h2>实时预览</h2><span class="preview-tip">点击正文可编辑</span><div class="actions"><button class="button text" data-action="fit-sheet" aria-pressed="false">整页</button>${button('－','zoom-out',{kind:'text'})}<button id="zoom-label" data-action="fit" title="恢复适合宽度">100%</button>${button('＋','zoom-in',{kind:'text'})}<span id="page-count"></span></div></div><div id="preview-warnings"></div><div class="preview-scroll" id="editor-preview"></div></section></div>`;
}

export function versions(data,filter){
  const tabs=['进行中','已归档'].map((name,i)=>{
    const count=data.drafts.filter(r=>Boolean(r.archived)===Boolean(i)).length;
    return '<button class="filter-tab" data-action="filter" data-id="'+i+'" aria-pressed="'+(filter.archived===Boolean(i))+'">'+name+' ('+count+')</button>';
  });
  return `<section class="versions drafts">
    <header class="wb-head"><h1>我的简历</h1><div class="actions wrap">${button('回收站'+(data.trash?.length?' ('+data.trash.length+')':''),'trash',{kind:'outline'})}<a class="button primary" href="#create">${icon('plus',18)}新建简历</a></div></header>
    ${!data.drafts.length?`<div class="version-empty">${icon('logo',44)}<h2>还没有简历</h2><p>创建第一份简历后，可以在这里保存历史版本，或为不同岗位复制独立稿件。</p><a class="text-link" href="#workbench">去工作台导入材料 ${icon('arrow',16)}</a></div>`:`
    <div class="draft-tools"><div class="actions">${tabs.join('')}</div>
    ${data.drafts.length>1&&data.drafts.some(d=>d.parentId)?`<button class="filter-tab" data-action="group-drafts" aria-pressed="${!!filter.group}">按原稿分组</button>`:''}
    ${data.drafts.length>1||filter.query?`<input type="search" id="draft-search"  aria-label="搜索简历" placeholder="搜索名称、岗位或姓名" value="${esc(filter.query)}">
    <select aria-label="简历排序" id="draft-sort"><option value="recent">最近更新</option><option value="name" ${filter.sort==='name'?'selected':''}>名称排序</option></select>`:''}</div>
    <div id="draft-list" aria-live="polite">${draftRows(data.drafts,filter)}</div>`}
  </section>`;
}

export function draftRows(drafts,filter){
  const term=filter.query.trim().toLowerCase();
  const rows=drafts.filter(r=>Boolean(r.archived)===filter.archived &&
    [r.name,r.profile.target,r.profile.name].some(value=>value.toLowerCase().includes(term)));
  rows.sort((a,b)=>filter.sort==='name'?a.name.localeCompare(b.name,'zh-CN'):b.updated.localeCompare(a.updated));
  if(!rows.length)return `<p class="empty-record">${term?'找不到匹配的简历，请更换关键词。':filter.archived?'还没有归档的简历。':'所有简历都已归档，可切换到归档列表恢复。'}</p>`;
  const selected=rows.find(r=>r.id===filter.selected)||rows[0];
  const lookup=new Map(drafts.map(r=>[r.id,r]));
  const single=drafts.filter(r=>Boolean(r.archived)===filter.archived).length===1;
  if(single)return details(selected,lookup.get(selected.parentId),drafts.length,true);
  const family=r=>{
    const seen=new Set();
    while(r.parentId&&lookup.has(r.parentId)&&!seen.has(r.id)){
      seen.add(r.id);r=lookup.get(r.parentId);
    }
    return r;
  };
  const headers=new Map();
  if(filter.group){
    const families=new Map();
    for(const r of rows){
      const parent=family(r);
      if(!families.has(parent))families.set(parent,[]);
      families.get(parent).push(r);
    }
    rows.length=0;
    for(const [parent,list] of families){
      list.sort((a,b)=>Number(b===parent)-Number(a===parent));
      headers.set(list[0],parent.name+' · '+list.length+' 份');
      rows.push(...list);
    }
  }
  return `<div class="version-index">${rows.map(r=>`${headers.has(r)?'<h3 class="family-title">'+esc(headers.get(r))+'</h3>':''}<button class="record" data-action="select-version"  data-id="${esc(r.id)}" aria-pressed="${r===selected}">
    <i class="record-thumb" aria-hidden="true">${icon('logo',22)}</i><span><strong>${esc(r.name.trim()||'未命名简历')}</strong>
    <small>${esc(r.profile.target||r.style.name)} · ${dateLabel(r.updated)} 更新</small>
    ${!r.archived&&pendingEntries(r).length?`<small>待核对 ${pendingEntries(r).length} 段经历</small>`:''}</span>
    ${r.history.length?`<span class="version-count" aria-label="${r.history.length} 个历史版本">${icon('history',15)} ${r.history.length}</span>`:''}
    </button>`).join('')}</div>${details(selected,lookup.get(selected.parentId),drafts.length)}`;
}

const comparisonSummaries=new WeakMap();
function versionSummary(history,index){
  const older=history[index+1];
  if(!older)return '最早保存的版本';
  const current=history[index];
  const cache=comparisonSummaries.get(current);
  if(cache?.older===older)return cache.summary;
  const changes=differences(older.content,current.content).sections;
  const summary=changes.length?'较上一版更改了'+changes.slice(0,2).join('、')+(changes.length>2?'等 '+changes.length+' 项':''):'与上一版内容相同';
  comparisonSummaries.set(current,{older,summary});
  return summary;
}
function details(r,parent,total,single=false){
  const act=(label,action,kind='text',symbol='')=>button(label,action,{kind,symbol,id:r.id});
  const pending=single&&!r.archived?pendingEntries(r).length:0;
  const info=[r.profile.name,r.profile.target,r.style.name,single?dateLabel(r.updated)+' 更新':''].filter(Boolean);
  return `<section class="version-detail${single?' single-draft':''}" data-id="${esc(r.id)}">
    <div class="draft-summary">
      ${single?`<i class="record-thumb" aria-hidden="true">${icon('logo',26)}</i>`:''}
      <header><div><h2>${esc(r.name.trim()||'未命名简历')}</h2><p>${esc(info.join(' · '))}${pending?' · '+pending+' 段待核对':''}</p>
        ${parent?`<p>来源稿　${esc(parent.name||'未命名简历')}${parent.archived?'（已归档）':''}</p>`:''}</div>
        ${r.archived?act('恢复到列表','unarchive','primary'):act('在工作台编辑','open','outline','arrow')}</header>
      <div class="version-actions">${hasPreviewContent(r)?act('预览','preview-recent','text','eye'):''}
        ${r.archived?'':act('复制','copy','text','copy')}
        ${r.archived?'':act('重命名','rename','text','pencil')}
        ${total>1?act('对比简历','compare-drafts','text','compare'):''}
        ${r.archived?'':act('归档','archive','text','archive')}
        ${act('删除','draft-delete','text delete-link','trash')}
      </div>
    </div>
    <header class="history-heading"><h3>历史版本${r.history.length?' ('+r.history.length+')':''}</h3>${r.archived?'':act('保存版本','history','text','plus')}</header>
    ${r.history.length>1?button('比较两个历史版本','compare-history',{kind:'outline'}):''}
    ${r.history.length?r.history.map((v,i)=>`<button class="version-line" data-action="view-version" data-id="${esc(v.id)}">
      <b>V${r.history.length-i}</b><span><strong>${esc(v.note||v.content.name||'未命名简历')}</strong>
      <small class="version-meta">${esc(versionSummary(r.history,i))}<time>${dateLabel(v.at)} · ${esc(v.content.style.name)}</time></small></span>${icon('arrow',17)}</button>`).join(''):
    `<p class="version-note">${r.archived?'归档前没有保存历史版本。':'修改前可先保存一版，方便之后对比或恢复。'}</p>`}
  </section>`;
}

export function trashList(items,data){
  if(!items.length)return '<p>回收站为空。删除的简历和经历资料可在这里恢复。</p>';
  const seen=new Set();
  const conflicts=new Set();
  for(const {id,kind,item} of items){
    const key=kind+':'+item.id;
    if(data[kind].some(r=>r.id===item.id)||seen.has(key))conflicts.add(id);
    seen.add(key);
  }
  return `<p>恢复后回到原来的列表。归档稿仍会保留归档状态。</p>
  ${conflicts.size?'<p class="warning">同一记录已存在。默认保留现有内容，跳过的记录仍在回收站。选择另存副本即可同时保留两份。</p>':''}
  <div class="section-head"><label><input type="checkbox" data-all-trash> 全选</label><span data-picked aria-live="polite"></span></div>
  ${items.map(({id,item,kind,at})=>`<div class="trash-record"><label class="trash-line"><input type="checkbox" name="trash-item" value="${esc(id)}">
    <span><strong>${esc(kind==='drafts'?item.name||'未命名简历':item.title||item.raw.slice(0,48))}</strong>
    <small>${kind==='drafts'?(item.archived?'已归档简历':'简历')+' · '+item.history.length+' 个版本':'经历资料'} · ${dateLabel(at)}</small></span></label>
    ${conflicts.has(id)?`<label class="field">同一记录已存在<select data-conflict="${esc(id)}"><option value="skip">保留现有，跳过此条</option><option value="copy">另存为独立副本</option></select></label>`:''}</div>`).join('')}
  <div class="dialog-actions">${button('永久删除','trash-remove',{kind:'text delete-link'})}${button('恢复所选','trash-restore',{kind:'primary'})}</div>`;
}

// Match entries by stable ID so an insertion does not mark every following row as changed.
export function textChanges(before,after,leftLabel='历史版本',rightLabel='当前稿',diff=differences(before,after)){
  const rows=[];
  function add(label,oldText='',newText=''){
    if(oldText===newText)return;
    const a=Array.from(oldText||''),b=Array.from(newText||'');
    let start=0,end=0;
    while(start<a.length&&a[start]===b[start])start++;
    while(end<Math.min(a.length,b.length)-start&&a[a.length-1-end]===b[b.length-1-end])end++;
    const highlight=chars=>{
      if(!chars.length)return '<span class="muted">无</span>';
      const cut=chars.length-end;
      return esc(chars.slice(0,start).join(''))+(cut>start?'<mark>'+esc(chars.slice(start,cut).join(''))+'</mark>':'')+esc(chars.slice(cut).join(''));
    };
    rows.push(`<tr><th scope="row">${esc(label)}</th><td>${highlight(a)}</td><td>${highlight(b)}</td></tr>`);
  }
  for(const item of diff.rows)add(item.kind+' · '+item.label,item.left,item.right);
  if(!rows.length)return '';
  return `<table class="text-diff"><thead><tr><th>变更项</th><th>${esc(leftLabel)}</th><th>${esc(rightLabel)}</th></tr></thead><tbody>${rows.join('')}</tbody></table>`;
}

export function compareVersions({dialog,openDialog},title,items,a,b){
  if(items.length<2)return;
  const options=items.map((item,i)=>`<option value="${i}">${esc(item.label)}</option>`).join('');
  openDialog(title,`<div class="form-grid"><label class="field">左侧版本<select id="history-left">${options}</select></label>
    <label class="field">右侧版本<select id="history-right">${options}</select></label></div>
    <div id="history-difference" aria-live="polite"></div>`,true);
  const left=dialog.querySelector('#history-left'),right=dialog.querySelector('#history-right');
  left.selectedIndex=a;right.selectedIndex=b;
  const area=dialog.querySelector('#history-difference');
  let manual={};
  function compare(event){
    if(event)manual={};
    if(left.value===right.value){area.textContent='请选择两个不同版本。';return;}
    const pair=[items[left.value],items[right.value]];
    const [old,next]=pair.map(item=>item.content);
    const changes=differences(old,next,manual),diff=changes.sections;
    const choices=changes.candidates.map(({key,label,possible})=>`<label class="field">${esc(label)} · 确认右侧对应条目<select data-pair="${esc(key)}"><option value="">分别显示</option>${possible.map((x,i)=>`<option value="${esc(x.id)}">${i+1}. ${esc([x.title,x.date,x.text?.slice(0,50)].filter(Boolean).join(' · '))}</option>`).join('')}</select></label>`).join('');
    area.innerHTML=`<p>${diff.length?'变化栏目　'+esc(diff.join('、')):'两个版本内容一致。'}</p>
      <details class="pair-preview"><summary>并排预览</summary><div>${pair.map(v=>`<section><h3>${esc(v.label)}</h3><div></div></section>`).join('')}</div></details>`+
      choices+(Object.keys(manual).length?'<button class="button text" data-reset-pair>重置条目对应关系</button>':'')+textChanges(old,next,pair[0].label,pair[1].label,changes);
    for(const el of area.querySelectorAll('[data-pair]'))el.onchange=()=>{manual[el.dataset.pair]=el.value;compare();};
    area.querySelector('[data-reset-pair]')?.addEventListener('click',compare);
    const preview=area.querySelector('details');
    preview.ontoggle=()=>{
      if(!preview.open||!preview.isConnected)return;
      preview.querySelectorAll('section>div').forEach((el,i)=>showPages(el,paginate(pair[i].content)));
      preview.ontoggle=null;
    };
  }
  left.onchange=right.onchange=compare;compare();
}
