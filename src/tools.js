import {workbench} from './workbench.js';
import * as m from './model.js';
import {esc,icon,downloadBlob} from './ui.js';
import {session,modelAccess,configure,reviewJob} from './services.js';
import {analyzeJobDescription,visibleResumeText,jobCopy,evidenceFor,ruleVersion} from './match.js';
import {planRestore,backupBlob,backupLimit,checkMerge} from './restore.js';
const css=document.createElement('link');
css.rel='stylesheet';css.href='/src/tools.css';document.head.append(css);
function btn(label,run,kind='outline',symbol=''){
  const b=document.createElement('button');
  b.className='button '+kind;b.type='button';
  if(symbol)b.innerHTML=icon(symbol,17);
  b.append(label);b.onclick=run;
  return b;
}
async function api(path,payload,signal){
  const r=await fetch('/api/'+path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload),signal});
  if(!r.ok)throw Error((await r.json()).error);
  return ['word','source'].includes(path)?r.blob():r.json();
}
function panel(ctx,title,body,wide=false){
  ctx.openDialog(title,'<section class="utilities">'+body+'<p role="status"></p><div class="actions wrap footer-tools"></div></section>',wide);
  const area=ctx.dialog.querySelector('.utilities');
  area.add=(...args)=>area.querySelector('.footer-tools').append(btn(...args));
  area.report=msg=>area.querySelector('[role=status]').textContent=msg;
  return area;
}
export function attachWord(dialog,draft,blocking,notify){
  const b=btn('下载 Word',async()=>{
    b.disabled=true;
    try{downloadBlob(await api('word',{draft:{...m.exportDraft(draft),shapes:[]}}),draft.name+'.docx');}
    catch(e){notify(e.message,true);}finally{b.disabled=false;}
  });
  b.disabled=!!blocking.length;
  b.title='可编辑文字版，不含自由绘制的图形';
  dialog.querySelector('.dialog-actions').prepend(b);
}
function match(ctx,r){
  const choices=ctx.data.drafts.filter(d=>!d.archived||d===r);
  const p=panel(ctx,'岗位匹配',`<p><label>分析简历 <select aria-label="分析简历">${choices.map(d=>`<option value="${esc(d.id)}" ${d===r?'selected':''}>${esc(d.name)} · ${esc(d.profile.target||'未填写方向')}</option>`).join('')}</select></label> 仅核对可见栏目，不计求职方向、联系方式和图形文字。</p>
  <label class="field">岗位描述<textarea rows="6" maxlength="12000" placeholder="粘贴招聘要求，例如熟悉 Figma 和用户调研"></textarea></label><div class="coverage" aria-live="polite"></div>`,true);
  p.classList.add('match-pane');

  const input=p.querySelector('textarea'),result=p.querySelector('.coverage');
  function draw(){
    const v=r.match;
    const analyze=p.querySelector('.footer-tools button');
    if(analyze)analyze.textContent=v?'重新分析':'分析岗位';
    if(!v){
      result.innerHTML='<h3>当前简历正文</h3><div class="wb-text">'+esc(visibleResumeText(r)||'填写简历后可以在这里对照正文。')+'</div>';
      return;
    }
    if(input.value.trim()!==v.text){
      result.innerHTML='<h3>岗位描述已更改</h3><p>重新分析当前岗位，或载入这份简历之前的岗位描述。</p>';
      result.append(btn('载入上次岗位描述',()=>{input.value=v.text;draw();resize();input.focus();}));
      return;
    }
    if(!visibleResumeText(r)){
      result.innerHTML='<h3>暂无法评估</h3><p>先填写项目、实习、技能或其他可见正文。单填求职方向不计入覆盖率。</p>';
      return;
    }
    if(v.source!==visibleResumeText(r)||v.ruleVersion!==ruleVersion){
      result.innerHTML='<h3>需要重新分析</h3><p>简历内容或分析规则已变化，请重新分析当前岗位。</p>';
      return;
    }
    const all=evidenceFor(r,[...v.matched,...v.missing]);
    const {requirements,total,fulfillment,practice,met,partial}=analyzeJobDescription(v.text,r);
    const missing=requirements.filter(g=>!g.optional&&!g.manual&&g.state!=='已体现');
    const sources=new Map(all.map(e=>[e.term,e.hits]));
    const jump=(key,label)=>`<button type="button" data-proof="${key}">${label} ${icon('arrow',14)}</button>`;
    function requirement(g){
      const hits=g.label.split(' 或 ').flatMap(term=>sources.get(term)||[]);
      const status=g.manual?'人工核实':g.practice?'有经历依据':g.state==='已体现'?'正文已提及':g.state;
      const options=g.manual?[['education','查看教育背景'],['internship','查看实习经历']]:
        [['projects','项目经历'],['internship','实习经历'],['entries','校园经历'],['skills','技能与特长']];
      const links=hits.length?hits.map(h=>`<button type="button" data-proof="${esc(h.key)}" data-row="${esc(h.id||'')}">${esc(h.label)} · ${esc(h.quote)} ${icon('arrow',14)}</button>`).join(''):
        `<div class="jd-jump">${options.map(([key,name])=>jump(key,esc(r.titles?.[key]||name))).join('')}</div>`;
      return `<details class="match-proof"><summary><span>${esc(g.label)}${g.kind==='必需'?' · 必需':''}</span><small>${esc(status)}</small>${icon('down',15)}</summary>
        ${hits.length?'':'<p>如有相关经历，可前往对应栏目核对。</p>'}${links}</details>`;
    }
    function group(title,items){
      return items.length?`<section class="jd-group"><h3>${title} · ${items.length}</h3>${items.map(requirement).join('')}</section>`:'';
    }
    result.scrollTop=0;
    result.innerHTML=`<div class="jd-result">
      <div><span>要求满足度</span><strong>${total?fulfillment+'%':'—'}</strong></div>
      <div>${total?`<b>${total} 项要求中，${met} 项已体现</b>
        <p>${practice} 项有经历依据${partial?'，'+partial+' 项有相关技能':''}</p>`:'没有可自动评估的核心要求'}</div></div>
      ${group('需要补充或核对',missing)}
      ${group('需要人工核实',requirements.filter(g=>g.manual))}
      ${group('已体现',requirements.filter(g=>!g.optional&&!g.manual&&g.state==='已体现'))}
      ${group('加分项',requirements.filter(g=>g.optional))}
      <details class="jd-help"><summary>关键词覆盖率 ${v.assessable?Number(v.score)+'%':'—'} · 查看计算方式</summary>
      <p>覆盖率按关键词权重计算。要求满足度将任选条件合并，相关技能按半项估算，加分项和人工核实项不计入。经历依据为项目、校园或实习中的直接提及，不能证明熟练程度。</p></details>`;
    for(const link of result.querySelectorAll('[data-proof]')){
      link.onclick=()=>ctx.openSection(r,link.dataset.proof,link.dataset.row?'[data-entry="'+CSS.escape(link.dataset.row)+'"] :is(input,textarea)':':is([data-action=row-add],[data-action=entry-add],input,textarea)');
    }
  }
  input.value=r.match?.text||'';
  function resize(){input.style.height='auto';input.style.height=Math.min(innerHeight*.46,input.scrollHeight+6)+'px';}
  draw();resize();input.oninput=()=>{resize();draw();p.report('');};
  p.querySelector('select').onchange=e=>{
    r=choices.find(d=>d.id===e.target.value);
    if(!input.value.trim())input.value=r.match?.text||'';
    draw();resize();p.report('');
  };
  p.add(r.match?'重新分析':'分析岗位',()=>{
    try{r.match={...analyzeJobDescription(input.value,r),source:visibleResumeText(r)};ctx.save();draw();p.report('');}
    catch(e){p.report(e.message);}
  },'primary');
  p.add('创建投递副本',()=>{
    try{analyzeJobDescription(input.value,r);}catch(e){p.report(e.message);input.focus();return;}
    const form=panel(ctx,'创建投递副本',`<p>原稿　${esc(r.name||'未命名简历')}</p>
      <label class="field">投递岗位<input id="job-title" maxlength="100" value="${esc(r.profile.target)}" placeholder="例如 数据分析实习生"></label>
      <label class="trash-line"><input type="checkbox" checked id="job-sort">优先展示与岗位相关的条目</label>
      <p>在校园经历、项目、实习和技能各栏内按关键词排序。原稿保留，未匹配的要求不会写入简历。</p>`);
    const title=form.querySelector('#job-title');
    title.select();
    form.add('创建并编辑',()=>{
      try{ctx.addResume(jobCopy(r,input.value,title.value,form.querySelector('#job-sort').checked));}
      catch(e){form.report(e.message);title.focus();}
    },'primary');
  });
  p.add('AI 深度分析',()=>{
    const text=visibleResumeText(r),jd=input.value.trim();
    if(!text||!jd)return p.report('请先填写简历正文和岗位描述。');
    if(text.length>20000||jd.length>3500)return p.report('请将正文缩短至 20000 字以内，岗位描述缩短至 3500 字以内。');
    ctx.closeDialog();reviewJob(text,jd);
  });
  p.add('清除记录',()=>{delete r.match;ctx.save();input.value='';draw();resize();p.report('');});
}
function backup(ctx,close,report){
  const file=document.createElement('input');file.type='file';file.accept='.json';
  file.onchange=async()=>{
    try{
      if(!file.files[0])return;
      if(file.files[0].size>backupLimit)throw Error('备份文件超过 40 MB');
      const plan=planRestore(await file.files[0].text(),ctx.data);
      close();
      const labels={drafts:'简历',library:'经历',custom:'模板',wizard:'分步草稿'};
      const review=panel(ctx,'核对备份',`<p>新增${esc(plan.summary)}已有 ${plan.skipped} 项，其中 ${plan.conflicts.length} 项内容不同。默认保留当前资料。</p>
        ${plan.conflicts.map(({key,incoming,current})=>`<label class="field">${labels[key]} · ${esc(incoming.name||incoming.title||incoming.profile?.name||'未命名')}
          <small>当前　${esc(describe(current))}<br>备份　${esc(describe(incoming))}</small>
          <select><option value="keep">保留当前内容</option>${key==='wizard'?'':'<option value="copy">另存为副本</option>'}<option value="replace">使用备份内容${key==='drafts'?'并保留当前版本':'（先下载当前备份）'}</option></select></label>`).join('')}`);
      function describe(item){
        return (item.raw||[item.name,item.profile?.target,item.layout,item.color,item.step!=null?'第 '+(item.step+1)+' 步':'',item.updated].filter(Boolean).join(' · ')).slice(0,120);
      }
      review.add('取消',ctx.closeDialog);
      review.add('确认合并',async()=>{
        const choices=[...review.querySelectorAll('select')].map(s=>s.value);
        let changes;
        try{changes=plan.resolve(choices);checkMerge(ctx.data,changes);}catch(e){return review.report(e.message);}
        if(plan.conflicts.some(({key},i)=>key!=='drafts'&&choices[i]==='replace'))
          downloadBlob(backupBlob(ctx.data),'合并前的简历工坊备份.json');
        const previous={...ctx.data};
        review.inert=true;
        try{
          if(await ctx.save(changes))location.reload();
          else{Object.assign(ctx.data,previous);review.report('合并未保存，请检查可用空间或重新载入最新资料。');}
        }finally{review.inert=false;}
      },'primary');
    }catch(e){report(e.message);}
  };
  file.click();
}
function task(op,job,extra={}){
  if(!session.jobs)throw Error('请重启工作台版服务，启用后台导入。');
  const auth={id:session.id};
  if(!session.id){
    const k='workshop-import-key';
    if(!localStorage.getItem(k))localStorage.setItem(k,Array.from(crypto.getRandomValues(new Uint8Array(32)),x=>x.toString(16).padStart(2,'0')).join(''));
    auth.guest=localStorage.getItem(k);
  }
  return api(op==='summarize'?'extract':'jobs',{...auth,op,job,...extra});
}
function refreshQueue(ctx){
  const box=ctx.root.querySelector('.wb-queue');
  if(box)watchJobs(ctx,box);
}
function watchJobs(ctx,box,filter=null,batch=''){
  const ticket=Symbol();
  box.ticket=ticket;
  const dashboard=box.classList.contains('wb-queue');
  const live=()=>box.isConnected&&box.ticket===ticket&&(dashboard||filter||ctx.dialog.open);
  const status=j=>j.draftId?'已生成':j.collected?'已存入资料库':j.state==='running'?'解析中 '+(j.done+j.failed)+' / '+j.total:j.failed?j.failed+' 份失败':'可核对';
  const report=err=>{
    if(live())box.replaceChildren(document.createTextNode(err.message),btn('重新连接',poll));
  };
  async function review(j){
    if(!j.state)return reviewFiles(ctx,j);
    const result=await task('read',j.id);
    const files=result.files.filter(f=>!f.error);
    if(!files.length)throw Error('没有成功解析的文件，请重试。');
    const saved={id:j.id,at:j.at,name:j.name,files};
    const history=[saved,...(ctx.data.imports||[]).filter(v=>v.id!==j.id)];
    if(JSON.stringify(history).length>1500000){
      if(confirm('导入记录空间不足，无法长期保存。是否先临时核对本批文字？任务将在提交 24 小时后过期。'))reviewFiles(ctx,{...saved,temporary:true});else poll();
      return;
    }
    if(!await ctx.save({imports:history}))throw Error('未保存，请检查工作区。');
    if(!j.failed)await task('remove',j.id);
    refreshQueue(ctx);
    if(live()&&(!filter||!ctx.dialog.open))reviewFiles(ctx,saved);
  }
  async function remove(j){
    if(!confirm('移除导入任务、记录及保存的原文件？已生成的简历不会删除。'))return;
    if(j.state)await task('remove',j.id);
    await task('forget',j.id);
    if(ctx.data.imports?.some(v=>v.id===j.id)&&!await ctx.save({imports:ctx.data.imports.filter(v=>v.id!==j.id)}))throw Error('未能移除记录。');
    refreshQueue(ctx);poll();
  }
  async function poll(){
    if(!live())return;
    try{
      const {jobs,summaries=[]}=await task('list');
      const results=summaries.filter(s=>ctx.data.imports?.some(h=>h.id===s.job));
      const labels={running:'AI 正在汇总',failed:'汇总失败，重新核对后可重试',done:'AI 汇总待核对'};
      if(!live())return;
      if(dashboard){
        box.replaceChildren();
        const metric=box.parentNode.querySelector('.wb-stats [data-wb=jobs] strong');
        if(metric)metric.textContent=new Set([...(ctx.data.imports||[]),...jobs].map(j=>j.id)).size;
        const updates=[];
        if(results.length)updates.push(labels[results[0].state]);
        if(jobs.length){
          const j=jobs.find(v=>v.failed)||jobs[0];
          updates.push('后台导入（'+jobs.length+'） · '+j.name+' · '+status(j));
        }
        if(updates.length)box.append(btn(updates.join('　')+'　查看任务',records,'text','folder'));
      }else{
        const history=(ctx.data.imports||[]).filter(h=>!jobs.some(j=>j.id===h.id));
        const query=filter?.querySelector('input').value.trim().toLowerCase();
        const state=filter?.querySelector('select').value;
        const rows=[];
        for(const j of [...jobs,...history]){
          const summary=results.find(s=>s.job===j.id);
          if(batch&&j.id!==batch||state&&state!==(summary?.state||j.state||(j.draftId?'created':j.collected?'collected':'done')))continue;
          if(query&&![j.name,j.target,...(j.errors||[]),...(j.names||j.files?.map(f=>f.name)||[])].join(' ').toLowerCase().includes(query))continue;
          const row=document.createElement('div');row.className='job-row';
          const title=document.createElement('span');
          title.innerHTML='<strong>'+esc(j.name)+'</strong><small>'+esc([j.target,status(j),m.dateLabel(j.at)].filter(Boolean).join(' · '))+'</small>';
          row.append(title);
          const draft=ctx.data.drafts.find(d=>d.id===j.draftId&&!d.archived);
          if(draft)row.append(btn('打开简历',()=>ctx.openResume(draft),'text'));
          if(summary){
            if(summary.state==='done')row.append(btn('核对 AI 汇总',async()=>{
              try{
                const data=await task('candidate',j.id);
                if(live()&&data.candidate)candidates(ctx,data.candidate,j,true);
              }catch(e){report(e);}
            },'primary'));
            else title.querySelector('small').textContent+=' · '+labels[summary.state];
          }
          if(j.state==='running'){
            const bar=document.createElement('progress');bar.max=j.total;bar.value=j.done+j.failed;row.append(bar);
          }else if(summary?.state!=='running'&&(!j.state||j.done)){
            const open=btn('核对提取文字',async e=>{
              e.currentTarget.disabled=true;
              try{await review(j);}catch(err){report(err);}
            },'primary');
            if(batch)box.closest('.utilities').querySelector('.footer-tools').replaceChildren(open);
            else row.append(open);
          }
          if(j.failed){
            const info=document.createElement('small');
            info.textContent=(j.errors||[]).join('；');row.append(info);
            row.append(btn('重试失败项',async()=>{
              try{await task('retry',j.id);if(batch)box.closest('.utilities').querySelector('.footer-tools').replaceChildren();poll();refreshQueue(ctx);}catch(err){report(err);}
            }));
          }
          if(!batch)row.append(btn('移除',()=>remove(j).catch(report),'text'));
          rows.push(row);
        }
        if(!rows.length&&!query&&!state&&!batch){
          box.innerHTML='<div class="import-empty"><h3>还没有导入记录</h3><p>点击右上角「导入材料」，选择简历、课程报告或证书。解析后可在这里核对原文。</p></div>';
        }else box.replaceChildren(...(rows.length?rows:['暂无匹配记录，请更换关键词或状态。']));
      }
      if(results.some(s=>s.state==='running')||jobs.some(j=>j.state==='running'&&(!batch||j.id===batch)))setTimeout(poll,850);
    }catch(e){report(e);}
  }
  poll();
}
function records(){
  location.hash='library/imports';
}
function historyView(ctx,p){
  const list=p.querySelector('.job-list');
  list.insertAdjacentHTML('beforebegin','<div class="job-filter"><input type="search" placeholder="搜索文件、目录或岗位" aria-label="搜索导入记录"><select aria-label="导入状态"><option value="">全部状态</option><option value="running">解析中</option><option value="failed">有失败项</option><option value="done">可核对</option><option value="collected">已存入资料库</option><option value="created">已生成</option></select></div>');
  const filter=p.querySelector('.job-filter');
  filter.oninput=()=>watchJobs(ctx,list,filter);
  watchJobs(ctx,list,filter);
}
export function mount(ctx){
  const {root,page,current,data}=ctx;
  const preferences=btn('设置',()=>configure({
    data,
    download:()=>downloadBlob(backupBlob(data),'简历工坊备份.json'),
    restore:(close,report)=>backup(ctx,close,report)
  }),'text','settings');
  preferences.classList.add('open-settings');
  root.querySelector('.user-tools').prepend(preferences);
  if(page==='workbench'){
    workbench(ctx,{records,reviewFiles,match,imports,refreshQueue},ctx.workingId);
    const area=root.querySelector('.workbench');
    let revision=data.revision;
    ctx.dialog.onclose=()=>{
      if(area.isConnected&&!ctx.dialog.open&&revision!==data.revision)ctx.render();
    };
  }else ctx.dialog.onclose=null;
  if(page==='editor'){
    root.querySelector('.editor-heading [data-tool=interview]').before(btn('岗位匹配',()=>match(ctx,current()),'text jd-trigger','skills'));
  }
  if(page==='library'||page==='create'){
    if(page==='library'){
      const history=root.querySelector('.import-history');
      const head=root.querySelector('.library .page-heading');
      head.insertAdjacentHTML('afterend',`<nav class="library-tabs" aria-label="资料库视图">
        <a href="#library" ${history?'':'aria-current="page"'}>我的经历</a>
        <a href="#library/imports" ${history?'aria-current="page"':''}>导入记录</a></nav>`);
      if(history){
        historyView(ctx,history);
        head.append(btn('导入材料',()=>imports(ctx),'primary','upload'));
        ctx.dialog.onclose=()=>{
          if(history.isConnected&&!ctx.dialog.open)watchJobs(ctx,history.querySelector('.job-list'),history.querySelector('.job-filter'));
        };
        return;
      }
    }
    const target=root.querySelector('.library .page-heading,.starters .section-head');
    if(target){
      const upload=btn('导入材料',()=>imports(ctx),'outline','upload');
      const existing=target.querySelector('[data-action=library-new]');
      if(existing){
        const group=document.createElement('div');
        group.className='actions library-actions';existing.replaceWith(group);group.append(upload,existing);
      }else target.append(upload);
    }

  }
}



function imports(ctx,staged=[]){
  const p=panel(ctx,'导入材料',`<p>支持 PDF、Word（.docx）、图片、文本和表格（CSV）。每次最多 40 个文件，单个 8 MB，共 32 MB。扫描版 PDF 识别前 8 页。</p>
    <p>文件将传至${session.lan?'局域网服务所在电脑':'本机服务'}解析。任务加密暂存 24 小时，请及时核对保存。解析成功后默认只保留文字，确认前不会发送给模型。</p>
    ${session.id?'<label class="keep-source"><input type="checkbox"> 同时在账号内加密保留原文件</label>':''}
    <div class="actions wrap pickers"></div><progress hidden></progress><div class="batch-state"></div>`);
  const progress=p.querySelector('progress'),list=p.querySelector('.batch-state');
  function pick(folder,dropped){
    if(p.querySelector('.pickers button').disabled)return;
    const picker=document.createElement('input');
    picker.type='file';picker.multiple=true;picker.webkitdirectory=folder;
    picker.onchange=async()=>{
      const files=[...(dropped||picker.files)].filter(f=>/\.(pdf|docx|png|jpg|jpeg|webp|gif|bmp|csv|md|markdown|txt|json)$/i.test(f.name)&&!(f.webkitRelativePath||f.name).split('/').some(k=>k.startsWith('.')||k==='node_modules'));
      if(!files.length||files.length>40||files.some(f=>f.size>8388608)||files.reduce((n,f)=>n+f.size,0)>33554432)return p.report('请选择符合格式和大小限制的文件。');
      list.replaceChildren();progress.hidden=false;progress.max=files.length;progress.value=0;
      for(const b of p.querySelectorAll('.pickers button'))b.disabled=true;
      p.report('正在提交文件，提交完成后可关闭窗口。');
      try{
        const payload=[];
        for(const f of files){
          const data=await new Promise((resolve,reject)=>{
            const reader=new FileReader();reader.onload=()=>resolve(reader.result.split(',')[1]);reader.onerror=()=>reject(Error('文件读取失败'));reader.readAsDataURL(f);
          });
          payload.push({name:f.name,path:f.webkitRelativePath||f.name,data});
          progress.value++;
        }
        const batch=await task('start','',{files:payload,keep:!!p.querySelector('.keep-source input')?.checked});
        refreshQueue(ctx);
        if(!p.isConnected||!ctx.dialog.open)return;
        progress.hidden=true;
        p.querySelector('.drop-input').remove();zone.remove();
        p.ondrop=e=>e.preventDefault();
        p.report('文件已提交，可关闭窗口，在工作台继续查看进度。');
        watchJobs(ctx,list,null,batch.id);
      }catch(e){
        p.report(e.message);progress.hidden=true;
        for(const b of p.querySelectorAll('.pickers button'))b.disabled=false;
      }
    };
    if(dropped)picker.onchange();else picker.click();
  }
  const zone=p.querySelector('.pickers');
  zone.insertAdjacentHTML('beforebegin','<div class="drop-input">'+icon('upload',24)+'拖放文件到这里，或在下方选择</div>');
  p.ondragover=e=>{e.preventDefault();p.classList.add('dragging');};
  p.ondragleave=()=>p.classList.remove('dragging');
  p.ondrop=e=>{e.preventDefault();p.classList.remove('dragging');pick(false,e.dataTransfer.files);};
  if(staged.length){
    p.querySelector('.drop-input').textContent=staged[0].name+' · 共 '+staged.length+' 个文件';
    zone.append(btn('确认导入',()=>pick(false,staged),'primary','upload'));
  }else zone.append(btn('选择文件',()=>pick(false),'primary'),btn('选择文件夹',()=>pick(true)));
}
function reviewFiles(ctx,job){
  const p=panel(ctx,'核对提取文字',`<p>取消勾选可排除文件。可以先删去隐私内容，再决定是否发送。</p>
  ${job.files.map((f,i)=>`<div class="source-row"><label><input type="checkbox" checked> ${esc(f.name)}${f.truncated?'（已截取）':''}</label>
  <textarea rows="4" aria-label="材料 ${i+1}">${esc(f.text)}</textarea></div>`).join('')}
  <label class="field">目标岗位（可选）<input maxlength="120"></label>
  <p class="scope"></p>`,true);
  p.classList.add('review-files');
  const sources=document.createElement('div');
  sources.className='file-stack';
  p.querySelector('.source-row').before(sources);
  sources.append(...p.querySelectorAll('.source-row'));
  p.querySelectorAll('.source-row').forEach((row,i)=>{
    const file=job.files[i];
    if(file.source&&session.id)row.append(btn('下载原文件',async()=>{
      try{downloadBlob(await api('source',{id:session.id,source:file.source}),file.name);}
      catch(e){p.report(e.message);}
    },'text'));
  });
  const selected=()=>[...p.querySelectorAll('.source-row')].flatMap((row,i)=>{
    const text=row.querySelector('textarea').value.trim();
    return text&&row.querySelector('input').checked?[{name:job.files[i].name,status:'parsed',extracted_text:text}]:[];
  });
  const describe=()=>{
    const rows=selected();
    p.querySelector('.scope').textContent='模型汇总将发送所选文件名、正文和目标岗位至 '+modelAccess().provider+'，共 '+rows.length+' 份、'+rows.reduce((n,f)=>n+f.extracted_text.length,0)+' 字，可能产生费用。';
  };
  const target=p.querySelector('.field input');
  target.value=job.target||'';
  p.oninput=describe;describe();
  p.add('模型设置',()=>{configure();document.querySelector('#services').addEventListener('close',describe,{once:true});});
  p.add('手动整理',()=>{
    if(!selected().length)return p.report('请至少选择一份材料。');
    candidates(ctx,{items:selected().map(f=>({kind:'personal',title:f.name,text:f.extracted_text,file:f.name,evidence:f.extracted_text.slice(0,1200)})),profile:{target:p.querySelector('.field input').value}},job);
  });
  p.add('确认调用模型汇总',async e=>{
    const files=selected(),access=modelAccess();
    if(!files.length)return p.report('请至少选择一份材料。');
    if(!access.model||access.saved&&!session.saved?.some(s=>s.provider===access.provider))return p.report('请在模型设置中填写密钥和模型，或选择手动整理。');
    const b=e.currentTarget;
    b.disabled=true;p.report(job.temporary?'临时汇总中，请勿关闭。':'正在汇总，关闭后可从工作台的导入记录继续核对。');
    try{
      if(job.temporary){
        const result=await api('extract',{...access,files,target:target.value});
        if(p.isConnected&&ctx.dialog.open)candidates(ctx,result.candidate,job);
        return;
      }
      if(target.value!==job.target){
        job.target=target.value;
        if(!await ctx.save())throw Error('未保存岗位，请检查工作区。');
      }
      await task('summarize',job.id,{...access,files,target:target.value});
      refreshQueue(ctx);
      while(p.isConnected&&ctx.dialog.open){
        await new Promise(resolve=>setTimeout(resolve,1000));
        const r=await task('candidate',job.id);
        if(!p.isConnected||!ctx.dialog.open)return;
        if(r.state==='failed')throw Error('汇总失败，请检查模型和连接后重新确认。');
        if(r.candidate){candidates(ctx,r.candidate,job,true);return;}
      }
    }catch(err){p.report(err.message);}finally{b.disabled=false;}
  },'primary');
}
function candidates(ctx,c,job,fromModel=false){
  const items=c.items||[];
  const p=panel(ctx,'核对导入内容',`<p>仅存入资料库时，只保存勾选的经历和来源，跳过个人资料。生成新简历时会使用左侧资料。</p>
    <p>${esc((c.warnings||[]).join(' '))}</p>
    <div class="candidate-profile"><h3>基本资料</h3><div class="form-grid">${Object.keys(c.profile||{}).filter(k=>Object.hasOwn(m.fields,k)).map(k=>`<label class="field">${m.fields[k]}<input data-profile="${k}" value="${esc(c.profile[k])}"></label>`).join('')}</div>
    ${['summary','skills','awards'].map(k=>`<label class="field">${m.sections[k]}<textarea data-part="${k}" rows="2">${esc(k==='summary'?c.summary||'':(c[k]||[]).join('\n'))}</textarea></label>`).join('')}
    </div><div class="candidate-items"><h3>经历与原文</h3>${items.length?'':'<p>没有识别到经历，可在编辑器里添加。</p>'}
    ${items.map((item,i)=>`<section class="source-row" data-index="${i}"><label><input type="checkbox" checked> 采用第 ${i+1} 条 · ${esc(item.file)}</label>
    <p>${esc(item.evidence||'')}</p>
    <select aria-label="经历类型">${Object.entries({...m.types,internship:'实习经历',projects:'项目经历'}).map(([k,v])=>`<option value="${k}" ${k===item.kind?'selected':''}>${v}</option>`).join('')}</select>
    <input data-title aria-label="名称" placeholder="项目名称或实习单位" value="${esc(item.organization||item.title)}">
    <div class="form-grid"><input data-role aria-label="角色" placeholder="角色或岗位" value="${esc(item.role)}"><input data-date aria-label="时间" placeholder="起止时间" value="${esc([item.start,item.end].filter(Boolean).join(' – '))}"></div>
    <textarea aria-label="经历正文" rows="5">${esc(item.text)}</textarea></section>`).join('')}</div>`,true);
  async function accept(onlyLibrary){
    const profile=Object.fromEntries([...p.querySelectorAll('[data-profile]')].map(el=>[el.dataset.profile,el.value.trim()]));
    const draft=m.draft(profile.target||'导入的简历',profile);
    const library=[];
    for(const el of p.querySelectorAll('[data-part]')){
      const k=el.dataset.part;
      if(k==='summary')draft.summary=el.value.trim();
      else draft.rows[k]=el.value.split('\n').filter(t=>t.trim()).map(title=>({...m.row(k),title}));
    }
    for(const row of p.querySelectorAll('.source-row')){
      if(!row.querySelector('input').checked)continue;
      const k=row.querySelector('select').value,title=row.querySelector('[data-title]').value.trim(),raw=row.querySelector('textarea').value.trim();
      const role=row.querySelector('[data-role]').value.trim(),date=row.querySelector('[data-date]').value.trim();
      const original=items[Number(row.dataset.index)];
      const trace={sourceFile:original.file||'',sourceQuote:original.evidence||'',importId:job.id};
      if(!raw)return p.report('请填写正文或取消勾选空白经历。');
      const type=k==='projects'?'personal':k;
      const source={...m.experience(type),...trace,title,role,date,raw};
      if(raw.length>7000)return p.report('单条经历最多 7000 字，请先精简正文。');
      const same=[...ctx.data.library,...library].find(v=>v.type===type&&v.raw===raw&&v.title===title&&v.role===role&&(v.date||'')===date);
      if(!same)library.push(source);
      if(!onlyLibrary){
        const key=m.destination(source);
        m.insertMaterial(draft,same||source,key,{text:key==='entries'?[role,raw].filter(Boolean).join('\n'):raw});
      }
    }
    if(onlyLibrary&&!library.length)return p.report('没有可新增的经历。请勾选内容，已存在的相同经历会自动跳过。');
    const controls=p.querySelectorAll('.footer-tools button');
    controls.forEach(b=>b.disabled=true);
    const imports=(ctx.data.imports||[]).map(v=>v.id===job.id?{...v,target:profile.target||v.target||'',...(onlyLibrary?{collected:true}:{draftId:draft.id})}:v);
    const changes={imports,library:[...library,...ctx.data.library]};
    if(!onlyLibrary)changes.drafts=[m.naming(draft,ctx.data.drafts,job.files?.[0]?.name?.replace(/\.[^.]+$/,'')||'导入的简历'),...ctx.data.drafts];
    if(await ctx.save(changes)){
      if(fromModel&&!onlyLibrary)await task('forget',job.id).catch(()=>ctx.notify('已生成简历，后台记录稍后过期。'));
      if(!onlyLibrary)return ctx.openResume(draft);
      ctx.closeDialog();
      if(location.hash==='#library')ctx.render();
      else location.hash='library';
      ctx.notify('已存入 '+library.length+' 条经历');
    }else{
      controls.forEach(b=>b.disabled=false);
      p.report('未能保存，请检查存储空间。');
    }
  }
  if(items.length)p.add('仅存入资料库',()=>accept(true),'outline');
  p.add('生成新简历',()=>accept(false),'primary');
}
