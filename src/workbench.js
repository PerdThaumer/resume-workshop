import {esc,icon} from './ui.js';
import {templates,types,reachable,dateLabel} from './model.js';
import {hasPreviewContent,paginate} from './preview.js';
import {session,modelAccess} from './services.js';
import {visibleResumeText} from './match.js';

const byRecent=(a,b)=>b.updated.localeCompare(a.updated);
const row=(symbol,title,detail,attr)=>`<button class="wb-row" ${attr}>${icon(symbol,20)}<span><strong>${esc(title)}</strong><small>${esc(detail)}</small></span>${icon('arrow',17)}</button>`;
const tool=k=>'data-wb="'+k+'"';
const action=(key,id='')=>'data-action="'+key+'" data-id="'+esc(id)+'"';
export function workbench(ctx,ops){
  const {data,root,layoutFor,openSection,sampleResume}=ctx;
  const active=data.drafts.filter(r=>!r.archived).sort(byRecent);
  const latest=active[0],jobs=data.imports||[];
  const waiting=active.filter(r=>r.entries.some(e=>!e.confirmed));
  const pending=waiting.reduce((n,r)=>n+r.entries.filter(e=>!e.confirmed).length,0);
  const suggestions=[];
  const section=(id,name,note)=>suggestions.push(row('pencil',name,note,tool(id)));
  if(data.wizard)suggestions.push(row('pencil','继续分步填写',['基本资料','校园经历','补充问题','核对内容'][data.wizard.step],action('start')));
  if(latest){
    if(!latest.profile.name.trim()||!reachable(latest))section('profile','补全基本资料','导出前需填写姓名和联系方式');
    if(pending)suggestions.push(row('history','核对经历',waiting[0].name,tool('pending')));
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
  const info=latest?[latest.profile.target,latest.style.name,dateLabel(latest.updated)+' 更新'].filter(Boolean).join(' · '):'从课程报告、实习证明或旧简历中提取经历。';
  const score=latest?.match;
  const metric=(label,n,attr)=>`<button ${attr}><span>${label}</span><strong>${n}</strong>${icon('arrow',16)}</button>`;
  const area=root.querySelector('.workbench');
  area.innerHTML=`<header class="wb-head"><h1>工作台</h1><div class="actions wrap">
    <button class="button outline" data-wb="settings">${icon('key',16)}<span></span></button>
    ${latest?'<button class="button primary" data-wb="import">'+icon('upload',16)+'导入材料</button>':''}
  </div></header>
  <div class="wb-top">
    <section class="wb-cover">
      <div class="wb-copy"><h2>${esc(title)}</h2><p>${esc(info)}</p>
      <div class="actions wrap">${latest?`<button class="button primary" ${action('open',latest.id)}>继续编辑 ${icon('arrow',17)}</button>
      <button class="button outline" data-wb="match">岗位匹配${score?(score.source===visibleResumeText(latest)?' · '+Number(score.score)+'%':' · 待更新'):''}</button>`:
      `<button class="button primary" data-wb="import">${icon('upload',18)}导入文件或文件夹</button>`}</div></div>
      <button class="wb-art" ${hasPaper?action('preview-recent',latest.id):action('template-preview','clean')} aria-label="${hasPaper?'预览最近简历':'预览模板示例'}"><span class="wb-sheet" aria-hidden="true"></span><span class="wb-caption">${hasPaper?'预览简历':'模板示例'} ${icon('expand',15)}</span></button>
    </section>
    <section class="wb-next"><h2>${latest?'下一步':'直接填写'}</h2>${suggestions.join('')}</section>
  </div>
  <div class="wb-stats">${metric('进行中简历',active.length,tool('drafts'))}${metric('待核对经历',pending,pending?tool('pending'):'disabled')}${metric('经历资料',entries.length,tool('library'))}${metric('导入记录',jobs.length,tool('jobs'))}</div>
  <div class="wb-lists">
    <section><header><h2>最近导入</h2><button data-wb="jobs">资料管理 ${icon('arrow',15)}</button></header>
      ${jobs.slice(0,3).map((j,i)=>row('folder',j.files[0].name,j.files.length+' 份文件 · '+dateLabel(j.at),tool('job'+i))).join('')||'<p>导入后可在这里重新核对提取的文字。</p>'}</section>
    <section><header><h2>最近经历</h2><button data-wb="library">经历库 ${icon('arrow',15)}</button></header>
      ${entries.slice(0,3).map(e=>row('pencil',e.title||types[e.type],e.raw,action('library-edit',e.id))).join('')||row('plus','记录第一段经历','课程作业、社团活动、竞赛或个人项目',action('library-new'))}</section>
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
  const sheet=area.querySelector('.wb-sheet');
  sheet.append(paginate(hasPaper?latest:sampleResume()).pages.firstElementChild);
  const observer=new ResizeObserver(entries=>{
    if(!area.isConnected)return observer.disconnect();
    for(const {target} of entries)target.firstElementChild.style.transform='scale('+target.clientWidth/794+')';
  });
  area.querySelectorAll('.wb-mini,.wb-sheet').forEach(el=>observer.observe(el));
  function updateModel(){
    const a=modelAccess();
    const ready=a.key||session.saved?.some(s=>s.provider===a.provider)||['共享服务','Ollama'].includes(a.provider);
    area.querySelector('[data-wb=settings] span').textContent=ready?a.provider+' · 模型设置':'配置 AI 服务';
  }
  updateModel();
  const handlers={settings:()=>{ops.configure();document.querySelector('#services').addEventListener('close',updateModel,{once:true});},
    import:()=>ops.imports(ctx),jobs:()=>ops.records(ctx),match:()=>ops.match(ctx,latest),
    templates:()=>location.hash='templates',drafts:()=>location.hash='home',library:()=>location.hash='library',pending:()=>openSection(waiting[0],'entries')};
  for(const b of area.querySelectorAll('[data-wb]')){
    const k=b.dataset.wb;
    b.onclick=handlers[k]||(k.startsWith('job')?()=>ops.reviewFiles(ctx,jobs[Number(k.slice(3))]):()=>openSection(latest,k));
  }
}
