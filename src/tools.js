import {workbench} from './workbench.js';
import * as m from './model.js';
import {esc,icon,downloadBlob} from './ui.js';
import {session,modelAccess,configure} from './services.js';
import {analyzeJobDescription,visibleResumeText} from './match.js';
import {planRestore} from './restore.js';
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
    try{downloadBlob(await api('word',{draft:{...draft,history:[],shapes:[],match:undefined}}),draft.name+'.docx');}
    catch(e){notify(e.message,true);}finally{b.disabled=false;}
  });
  b.disabled=!!blocking.length;
  b.title='可编辑文字版，不含自由绘制的图形';
  dialog.querySelector('.dialog-actions').prepend(b);
}
function match(ctx,r){
  const p=panel(ctx,'岗位匹配',`<p>${esc(r.name)} · 仅在浏览器中对照可见正文，分数表示关键词覆盖程度。</p>
  <label class="field">岗位描述<textarea rows="6" maxlength="10000" placeholder="粘贴招聘要求，例如熟悉 Figma 和用户调研"></textarea></label><div class="coverage" aria-live="polite"></div>`,true);
  p.classList.add('match-pane');
  const tags=words=>words.map(w=>'<span>'+esc(w)+'</span>').join('');
  const input=p.querySelector('textarea'),result=p.querySelector('.coverage');
  function draw(){
    const v=r.match;
    if(!v){
      result.innerHTML='<h3>当前简历正文</h3><div class="wb-text">'+esc(visibleResumeText(r)||'填写简历后可以在这里对照正文。')+'</div>';
      return;
    }
    result.innerHTML=`<strong>${Number(v.score)}%</strong> 关键词覆盖率<meter min="0" max="100" value="${Number(v.score)}" aria-label="覆盖率"></meter>
    <p>${esc(new Date(v.at).toLocaleString())}${v.source!==visibleResumeText(r)||input.value.trim()!==v.text?' · 内容已变化，请重新分析':''}</p>
    <h3>已体现</h3><div class="word-list">${tags(v.matched)||'暂无'}</div><h3>尚未体现</h3><div class="word-list gaps">${tags(v.missing)||'无'}</div>`;
  }
  input.value=r.match?.text||'';draw();input.oninput=draw;
  p.add('分析岗位',()=>{
    try{r.match={...analyzeJobDescription(input.value,r),source:visibleResumeText(r)};ctx.save();draw();p.report('');}
    catch(e){p.report(e.message);}
  },'primary');
  p.add('清除记录',()=>{delete r.match;ctx.save();input.value='';draw();p.report('');});
}
function backup(ctx,p){
  const file=document.createElement('input');file.type='file';file.accept='.json';
  file.onchange=async()=>{
    try{
      if(!file.files[0])return;
      if(file.files[0].size>16000000)throw Error('备份文件过大');
      const plan=planRestore(await file.files[0].text(),ctx.data);
      const review=panel(ctx,'核对备份',`<p>新增${esc(plan.summary)}已存在 ${plan.skipped} 项。默认保留当前资料。</p>${plan.conflicts.map(({incoming})=>`<label class="field">${esc(incoming.name)}<select><option value="keep">保留当前稿</option><option value="copy">另存为副本</option><option value="replace">使用备份稿并保存当前版本</option></select></label>`).join('')}`);
      review.add('取消',ctx.closeDialog);
      review.add('确认合并',async()=>{
        const changes=plan.resolve([...review.querySelectorAll('select')].map(s=>s.value));
        if(await ctx.save(changes))location.reload();else review.report('未能保存，请检查存储空间。');
      },'primary');
    }catch(e){p.report(e.message);}
  };
  file.click();
}
function records(ctx){
  const p=panel(ctx,'资料管理','<h3>文件导入</h3><p>从作业、证书或已有简历提取文字，核对后生成新稿。</p><div class="actions wrap source-actions"></div><div class="job-list"></div><h3>备份与恢复</h3><p>备份包含简历、经历、模板和分步草稿，不含密钥、导入记录及源文件。请妥善保管。</p>');
  p.querySelector('.source-actions').append(btn('导入材料',()=>imports(ctx),'primary','upload'),btn('模型与密钥',configure));
  for(const job of ctx.data.imports||[]){
    const row=document.createElement('div');row.className='job-row';
    row.append(btn(job.name,()=>reviewFiles(ctx,job),'text'),btn('移除',()=>{
      if(confirm('移除此条导入记录及保存的原文件？已生成的简历不会删除。')){
        ctx.save({imports:ctx.data.imports.filter(j=>j.id!==job.id)});row.remove();
      }
    },'text'));
    p.querySelector('.job-list').append(row);
  }
  p.add('下载备份',()=>downloadBlob(new Blob([JSON.stringify({...ctx.data,imports:undefined})],{type:'application/json'}),'简历工坊备份.json'));
  p.add('恢复备份',()=>backup(ctx,p));
}
export function mount(ctx){
  const {root,page,current,data}=ctx;
  if(page==='workbench'){
    workbench(ctx,{records,reviewFiles,match,imports,configure});
    const area=root.querySelector('.workbench');
    let revision=data.revision;
    ctx.dialog.onclose=()=>{
      if(area.isConnected&&!ctx.dialog.open&&revision!==data.revision)ctx.render();
    };
  }else ctx.dialog.onclose=null;
  if(page==='editor'){
    root.querySelector('.editor-heading .actions').prepend(btn('岗位匹配',()=>match(ctx,current()),'outline'));
  }
  if(page==='library'||page==='home'){
    root.querySelector('.user-tools').prepend(btn('资料管理',()=>records(ctx),'text'));
    const target=root.querySelector('.library .page-heading,.collection-heading .actions,.starters .section-head');
    if(target){
      const upload=btn('导入材料',()=>imports(ctx),'outline','upload');
      const existing=target.querySelector('[data-action=library-new]');
      if(existing){
        const group=document.createElement('div');
        group.className='actions library-actions';existing.replaceWith(group);group.append(upload,existing);
      }else target.append(upload);
    }
    const quick=root.querySelector('.draft-shortcuts');
    if(quick){
      const r=data.drafts.find(d=>!d.archived);
      const next=!r.profile.name.trim()||!m.reachable(r)?['profile','补充姓名和联系方式']:
        !r.profile.school.trim()?['education','补充学校信息']:
        r.entries.some(e=>!e.confirmed)?['entries','核对导入经历']:null;
      if(next)quick.querySelector('[data-id='+next[0]+'] span').textContent=next[1];
      const check=btn('',()=>match(ctx,r),'text');
      check.innerHTML='<strong>岗位匹配</strong><span>'+(r.match?(r.match.source===visibleResumeText(r)?Number(r.match.score)+'% 覆盖率':'重新分析'):'粘贴岗位描述')+'</span>'+icon('arrow',16);
      quick.append(check);
    }
  }
}



function imports(ctx,staged=[]){
  const p=panel(ctx,'导入材料',`<p>支持 PDF、Word（.docx）、图片、文本和表格（CSV）。每次最多 40 个文件，单个 8 MB，共 32 MB。扫描版 PDF 识别前 8 页。</p>
    <p>文件将传至${session.lan?'局域网服务所在电脑':'本机服务'}解析。默认仅保存文字，确认前不会发送给模型。</p>
    ${session.id?'<label class="keep-source"><input type="checkbox"> 同时在账号内加密保留原文件</label>':''}
    <div class="actions wrap pickers"></div><progress hidden></progress><ul></ul>`);
  const progress=p.querySelector('progress'),list=p.querySelector('ul');
  const abort=new AbortController();
  // A queued close from a previous panel can arrive after this dialog reopens.
  function cancelImport(){
    if(ctx.dialog.open&&p.isConnected)return;
    ctx.dialog.removeEventListener('close',cancelImport);
    abort.abort();
  }
  ctx.dialog.addEventListener('close',cancelImport);
  function pick(folder,dropped){
    if(p.querySelector('.pickers button').disabled)return;
    const picker=document.createElement('input');
    picker.type='file';picker.multiple=true;picker.webkitdirectory=folder;
    picker.onchange=async()=>{
      const files=[...(dropped||picker.files)].filter(f=>/\.(pdf|docx|png|jpg|jpeg|webp|gif|bmp|csv|md|markdown|txt|json)$/i.test(f.name)&&!(f.webkitRelativePath||f.name).split('/').some(k=>k.startsWith('.')||k==='node_modules'));
      if(!files.length||files.length>40||files.some(f=>f.size>8388608)||files.reduce((n,f)=>n+f.size,0)>33554432)return p.report('请选择符合格式和大小限制的文件。');
      list.replaceChildren();progress.hidden=false;progress.max=files.length;progress.value=0;
      for(const b of p.querySelectorAll('.pickers button'))b.disabled=true;
      const job={id:m.uid(),at:m.now(),files:[]};
      for(const file of files){
        if(!p.isConnected||abort.signal.aborted)return;
        p.report('正在解析 '+file.name);
        const li=document.createElement('li');list.append(li);
        try{
          const data=await new Promise((resolve,reject)=>{
            const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=reject;reader.readAsDataURL(file);
          });
          const r=await api('parse',{file:{name:file.name,data},keep:p.querySelector('.keep-source input')?.checked,id:session.id},abort.signal);
          job.files.push(r);
          li.textContent=file.name+' · '+r.text.length+' 字'+(r.truncated?'（截取前 5 万字）':'');
        }catch(e){li.textContent=file.name+' · '+e.message;}
        progress.value++;
      }
      if(!p.isConnected||abort.signal.aborted)return;
      for(const b of p.querySelectorAll('.pickers button'))b.disabled=false;
      if(!job.files.length)return p.report('没有可用文字，请检查文件。');
      job.name=job.files[0].name+' 等 '+job.files.length+' 份 · '+new Date().toLocaleDateString();
      const history=[job,...(ctx.data.imports||[])];
      if(JSON.stringify(history).length>1500000)p.report('导入记录空间不足，本次仅临时预览。可移除旧记录释放空间。');
      else if(await ctx.save({imports:history}))p.report('解析完成，在资料管理中可重新查看。');
      p.querySelector('.footer-tools').replaceChildren();
      p.add('核对提取文字',()=>reviewFiles(ctx,job),'primary');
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
  p.oninput=describe;describe();
  p.add('模型设置',()=>{configure();document.querySelector('#services').addEventListener('close',describe,{once:true});});
  p.add('手动整理',()=>{
    if(!selected().length)return p.report('请至少选择一份材料。');
    candidates(ctx,{items:selected().map(f=>({kind:'personal',title:f.name,text:f.extracted_text,file:f.name})),profile:{target:p.querySelector('.field input').value}});
  });
  p.add('确认调用模型汇总',async e=>{
    const files=selected(),access=modelAccess();
    if(!files.length)return p.report('请至少选择一份材料。');
    if(!access.model||access.saved&&!session.saved?.some(s=>s.provider===access.provider))return p.report('请在模型设置中填写密钥和模型，或选择手动整理。');
    const b=e.currentTarget;
    b.disabled=true;p.report('正在整理，可以关闭窗口放弃本次结果。');
    try{
      const r=await api('extract',{...access,files,target:p.querySelector('.field input').value});
      if(p.isConnected&&ctx.dialog.open)candidates(ctx,r.candidate);
    }catch(err){p.report(err.message);}finally{b.disabled=false;}
  },'primary');
}
function candidates(ctx,c){
  const items=c.items||[];
  const p=panel(ctx,'确认新稿内容',`<p>核对姓名、成果和日期。取消勾选可跳过该条，原有简历不会被修改。</p>
    <p>${esc((c.warnings||[]).join(' '))}</p>
    <div class="candidate-profile"><h3>基本资料</h3><div class="form-grid">${Object.keys(c.profile||{}).filter(k=>Object.hasOwn(m.fields,k)).map(k=>`<label class="field">${m.fields[k]}<input data-profile="${k}" value="${esc(c.profile[k])}"></label>`).join('')}</div>
    ${['summary','skills','awards'].map(k=>`<label class="field">${m.sections[k]}<textarea data-part="${k}" rows="2">${esc(k==='summary'?c.summary||'':(c[k]||[]).join('\n'))}</textarea></label>`).join('')}
    </div><div class="candidate-items"><h3>经历与原文</h3>${items.length?'':'<p>没有识别到经历，可在编辑器里添加。</p>'}
    ${items.map((item,i)=>`<section class="source-row"><label><input type="checkbox" checked> 采用第 ${i+1} 条 · ${esc(item.file)}</label>
    <p>${esc(item.evidence||'')}</p>
    <select aria-label="经历类型">${Object.entries({...m.types,internship:'实习经历',projects:'项目经历'}).map(([k,v])=>`<option value="${k}" ${k===item.kind?'selected':''}>${v}</option>`).join('')}</select>
    <input data-title aria-label="名称" placeholder="项目名称或实习单位" value="${esc(item.organization||item.title)}">
    <div class="form-grid"><input data-role aria-label="角色" placeholder="角色或岗位" value="${esc(item.role)}"><input data-date aria-label="时间" placeholder="起止时间" value="${esc([item.start,item.end].filter(Boolean).join(' – '))}"></div>
    <textarea aria-label="经历正文" rows="5">${esc(item.text)}</textarea></section>`).join('')}</div>`,true);
  p.add('生成新简历',async e=>{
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
      if(!raw)return p.report('请填写正文或取消勾选空白经历。');
      if(k==='internship'||k==='projects')draft.rows[k].push({...m.row(k),title,role,date,text:raw});
      else{
        const source={...m.experience(k),title,role,raw:[date,raw].filter(Boolean).join('\n')};
        library.push(source);draft.entries.push({...m.resumeEntry(source,[role,source.raw].filter(Boolean).join('\n')),confirmed:false});
      }
    }
    const b=e.currentTarget;b.disabled=true;
    if(await ctx.save({drafts:[draft,...ctx.data.drafts],library:[...library,...ctx.data.library]}))ctx.openResume(draft);
    else{b.disabled=false;p.report('未能保存，请检查存储空间。');}
  },'primary');
}
