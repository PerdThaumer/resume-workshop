import {esc,icon} from './ui.js';
import {templates,types,reachable,dateLabel} from './model.js';
import {hasPreviewContent,paginate} from './preview.js';
import {session,modelAccess} from './services.js';
import {visibleResumeText} from './match.js';

const byRecent=(a,b)=>b.updated.localeCompare(a.updated);
const selections=new WeakMap();
const row=(symbol,title,detail,attr)=>`<button class="wb-row" ${attr}>${icon(symbol,20)}<span><strong>${esc(title)}</strong><small>${esc(detail)}</small></span>${icon('arrow',17)}</button>`;
const tool=k=>'data-wb="'+k+'"';
const action=(key,id='')=>'data-action="'+key+'" data-id="'+esc(id)+'"';
export function workbench(ctx,ops,selectedId){
  const {data,root,layoutFor,openSection,sampleResume}=ctx;
  const active=data.drafts.filter(r=>!r.archived).sort(byRecent);
  if(selectedId)selections.set(data,{id:selectedId,recent:active[0]?.id});
  const selected=selections.get(data);
  if(selected&&selected.recent!==active[0]?.id)selections.delete(data);
  const latest=active.find(r=>r.id===selections.get(data)?.id)||active[0],jobs=data.imports||[];
  const waiting=active.filter(r=>r.entries.some(e=>!e.confirmed));
  const pending=waiting.reduce((n,r)=>n+r.entries.filter(e=>!e.confirmed).length,0);
  const suggestions=[];
  const section=(id,name,note)=>suggestions.push(row(id==='entries'?'folder':id,name,note,tool(id)));
  if(!latest&&data.wizard)suggestions.push(row('pencil','继续分步填写',['基本资料','校园经历','补充问题','核对内容'][data.wizard.step],action('start')));
  if(latest){
    if(!latest.profile.name.trim()||!reachable(latest))section('profile','补全基本资料','导出前需填写姓名和联系方式');
    if(waiting.includes(latest))suggestions.push(row('history','核对 '+latest.entries.filter(e=>!e.confirmed).length+' 段经历',latest.name,tool('review')));
    if(!latest.profile.school.trim()&&!latest.hidden.includes('education'))section('education','补充教育背景','填写学校、专业和课程');
    if(!latest.entries.length&&!latest.rows.projects.length&&!latest.hidden.includes('entries'))section('entries','添加一段经历','可从经历库复用');
    if(suggestions.length<3&&!latest.rows.skills.length&&!latest.hidden.includes('skills'))section('skills','整理专业技能','补充熟练程度和使用场景');
    if(suggestions.length<3)suggestions.push(row('grid','比较版式','用这份简历试排其他模板',tool('templates')));
    if(suggestions.length<3&&hasPreviewContent(latest))suggestions.push(row('eye','检查简历','预览分页，核对投递内容',action('preview-recent',latest.id)));
  }else{
    if(!data.wizard)suggestions.push(row('pencil','分步填写','按提示填写资料和经历',action('start')));
    suggestions.push(row('chat','AI 带我写','通过问答整理第一份初稿','data-tool="interview"'));
    suggestions.push(row('plus','空白简历','直接进入编辑器',action('blank')));
  }
  const entries=[...data.library].sort(byRecent);
  const hasPaper=latest&&hasPreviewContent(latest);
  const title=latest?latest.name.trim()||'未命名简历':'用已有材料起草';
  const info=latest?[latest.profile.target,latest.style.name,latest.entries.length+' 段校园经历',dateLabel(latest.updated)+' 更新'].filter(Boolean).join(' · '):'从课程报告、实习证明或旧简历中提取经历。';
  const score=latest?.match;
  const metric=(label,n,attr,symbol)=>`<button ${attr}>${icon(symbol,19)}<span>${label}</span><strong>${n}</strong>${icon('arrow',16)}</button>`;
  const area=root.querySelector('.workbench');
  area.innerHTML=`<header class="wb-head"><h1>工作台</h1><div class="actions wrap">
    <button class="button outline" data-wb="settings">${icon('key',16)}<span></span></button>
    ${latest?`<button class="button outline" data-action="start">${icon('pencil',16)}${data.wizard?'继续填写 · '+['基本资料','校园经历','补充问题','核对内容'][data.wizard.step]:'从经历生成'}</button>
    <button class="button outline" data-action="blank">${icon('plus',16)}新建空白</button>`:'<button class="button outline" data-wb="jobs">资料管理</button>'}
    ${latest?'<button class="button primary" data-wb="import">'+icon('upload',16)+'导入材料</button>':''}
  </div></header>
  <div class="wb-queue" aria-live="polite"></div>
  <div class="wb-top">
    <section class="wb-cover">
      <div class="wb-copy">
      ${active.length>1?`<label class="wb-switch">${icon('logo',16)} 切换简历（${active.indexOf(latest)+1}/${active.length}）<select aria-label="切换简历">${active.map((r,i)=>`<option value="${esc(r.id)}" ${r===latest?'selected':''}>${i+1}. ${esc(r.name||'未命名简历')} · ${esc(dateLabel(r.updated))}</option>`).join('')}</select></label>`:''}
      <h2 title="${esc(title)}">${esc(title)}</h2><p>${esc(info)}</p>
      <div class="actions wrap">${latest?`<button class="button primary" ${action('open',latest.id)}>继续编辑 ${icon('arrow',17)}</button>
      <button class="button outline" data-wb="match">岗位匹配${score?(score.source===visibleResumeText(latest)?' · '+Number(score.score)+'%':' · 待更新'):''}</button>`:
      `<button class="button primary" data-wb="import">${icon('upload',18)}导入文件或文件夹</button>`}</div>
      ${latest?'':'<small class="wb-hint">也可将 PDF、Word 或图片拖到此处</small>'}</div>
      <button class="wb-art" ${hasPaper?action('preview-recent',latest.id):action('template-preview','clean')} aria-label="${hasPaper?'预览最近简历':'预览模板示例'}"><span class="wb-sheet" aria-hidden="true"></span><span class="wb-caption">${hasPaper?'预览简历':'模板示例'} ${icon('expand',15)}</span></button>
    </section>
    <section class="wb-next"><h2>${latest?'下一步':'直接填写'}</h2>${suggestions.slice(0,3).join('')}</section>
  </div>
  <div class="wb-stats">${metric('进行中简历'+(data.drafts.length>active.length?'（共 '+data.drafts.length+'）':''),active.length,tool('drafts'),'logo')}${metric('待核对经历',pending,pending?tool('pending'):'disabled','history')}${metric('经历资料',entries.length,tool('library'),'folder')}${metric('导入记录',jobs.length,tool('jobs'),'upload')}</div>
  <div class="wb-lists">
    <section><header><h2>最近导入</h2><button data-wb="jobs">资料管理 ${icon('arrow',15)}</button></header>
      ${jobs.slice(0,6).map((j,i)=>row('folder',j.files[0].name,(j.target?j.target+' · ':'')+j.files.length+' 份文件 · '+dateLabel(j.at),tool('job'+i))).join('')||'<p>导入后可在这里重新核对提取的文字。</p>'}</section>
    <section><header><h2>最近经历</h2><button data-wb="library">经历库 ${icon('arrow',15)}</button></header>
      ${entries.slice(0,4).map(e=>row('pencil',e.title||types[e.type],types[e.type]+' · '+dateLabel(e.updated)+' · '+e.raw,action('library-edit',e.id))).join('')||row('plus','记录第一段经历','课程作业、社团活动、竞赛或个人项目',action('library-new'))}</section>
  </div>`;
  if(!data.drafts.length&&!entries.length&&!jobs.length){
    area.querySelector('.wb-stats').remove();
    area.querySelector('.wb-lists').outerHTML=`<section class="wb-choices">
      <header><h2>从模板开始</h2><a href="#templates">全部模板 ${icon('arrow',16)}</a></header>
      <div>${templates.slice(0,3).map(t=>`<button ${action('template-preview',t.id)}>
        <span class="wb-mini" aria-hidden="true"></span>
        <span><strong>${esc(t.name)}</strong><small>${esc(t.detail)}</small></span>${icon('arrow',18)}</button>`).join('')}</div></section>`;
    area.querySelectorAll('.wb-mini').forEach((el,i)=>el.append(layoutFor(null,templates[i]).pages.firstElementChild));
  }
  ops.refreshQueue(ctx);
  const sheet=area.querySelector('.wb-sheet');
  sheet.append(paginate(hasPaper?latest:sampleResume()).pages.firstElementChild);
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
  function updateModel(){
    const a=modelAccess();
    const ready=a.key||session.saved?.some(s=>s.provider===a.provider)||['共享服务','Ollama'].includes(a.provider);
    area.querySelector('[data-wb=settings] span').textContent=ready?a.provider+' · 模型设置':'配置 AI 服务';
  }
  updateModel();
  const handlers={settings:()=>{ops.configure();document.querySelector('#services').addEventListener('close',updateModel,{once:true});},
    import:()=>ops.imports(ctx),jobs:()=>ops.records(ctx),match:()=>ops.match(ctx,latest),review:()=>openSection(latest,'entries'),
    templates:()=>location.hash='templates/'+latest.id,drafts:()=>location.hash='home',library:()=>location.hash='library',pending:()=>openSection(waiting[0],'entries')};
  for(const b of area.querySelectorAll('[data-wb]')){
    const k=b.dataset.wb;
    b.onclick=handlers[k]||(k.startsWith('job')?()=>ops.reviewFiles(ctx,jobs[Number(k.slice(3))]):()=>openSection(latest,k));
  }
}
