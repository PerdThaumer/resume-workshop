const paths = {
  archive:'<rect x="3" y="4" width="18" height="4" rx="1"/><path d="M5 8v12h14V8m-9 4h4"/>',
  trash:'<path d="M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15m-8 4v7m4-7v7"/>',
  compare:'<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M12 4v16M6 9h3m6 0h3M6 13h3m6 0h3"/>',
  grip:'<path d="M9 5h.1M9 12h.1M9 19h.1M15 5h.1M15 12h.1M15 19h.1" stroke-width="3"/>',
  more:'<path d="M5 12h.1M12 12h.1M19 12h.1" stroke-width="3"/>',
  word:'<path d="M6 3h9l4 4v14H6zM14 3v5h5M9 11l1.5 6 2-4 2 4 1.5-6"/>',
  pdf:'<path d="M5 11V3h10l4 4v4M14 3v5h5M3 19v-6h2a1.5 1.5 0 0 1 0 3H3m6-3h1a3 3 0 0 1 0 6H9zM16 19v-6h4m-4 3h3"/>',
  photo:'<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="9" r="1.5"/><path d="m4 18 5-5 3 3 4-5 5 6"/>',
  settings:'<path d="M3 7h4m4 0h10M3 17h10m4 0h4"/><circle cx="9" cy="7" r="2.5"/><circle cx="15" cy="17" r="2.5"/>',
  expand:'<path d="M4 9V4h5m6 0h5v5m0 6v5h-5m-6 0H4v-5"/>',
  key:'<circle cx="8" cy="15" r="5"/><path d="M11.5 11.5 21 2m-4 4 3 3m-6 0 2 2"/>',
  chat:'<path d="M7 18l-4 3V6a3 3 0 0 1 3-3h12a3 3 0 0 1 3 3v9a3 3 0 0 1-3 3H7zM7 8h10M7 13h6"/>',
  profile:'<circle cx="12" cy="7.5" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
  education:'<path d="m2 9 10-5 10 5-10 5zM6 11v6q6 5 12 0v-6m4-2v7"/>',
  internship:'<rect x="2" y="7" width="20" height="14" rx="2"/><path d="M8 7V4h8v3M2 12q10 4 20 0M12 13v3"/>',
  skills:'<path d="M4 20v-6h3v6zM11 20V9h3v11zM18 20V4h3v16z"/>',
  certificates:'<circle cx="12" cy="9" r="6"/><path d="m8 14-2 8 6-3 6 3-2-8M10 9l1.5 1.5L14 8"/>',
  layout:'<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18M10 9v12"/>',
  shapes:'<circle cx="8" cy="8" r="5"/><path d="M15 10h6v11H10v-6"/>',
  course:'<path d="M5 3h14v18H5zM9 3v18M3 7h3m-3 5h3m-3 5h3m6-9h4m-4 4h3"/>',
  club:'<path d="M3 9h5l12-5v15L8 14H3zM8 9v5m-3 0 2 6h3l-2-6"/>',
  contest:'<path d="M7 3h10v6a5 5 0 0 1-10 0zM7 5H3v2a5 5 0 0 0 5 5m9-7h4v2a5 5 0 0 1-5 5m-4 2v5m-4 2h8"/>',
  personal:'<rect x="4" y="4" width="16" height="13" rx="2"/><path d="M2 20h20M8 9l2 2-2 2m5 0h3"/>',
  logo:'<path d="M6 3h9l4 4v14H6z"/><path d="M14 3v5h5M9 12h7m-7 4h7"/>',
  home:'<path d="m3 10 9-7 9 7v10H3z"/><path d="M9 20v-6h6v6"/>',
  folder:'<path d="M3 7h7l2 2h9v11H3zM3 7V5h7l2 2h7v2"/>',
  grid:'<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
  plus:'<path d="M12 5v14M5 12h14"/>', arrow:'<path d="M5 12h14m-6-6 6 6-6 6"/>',
  back:'<path d="M19 12H5m6-6-6 6 6 6"/>', up:'<path d="m6 15 6-6 6 6"/>', down:'<path d="m6 9 6 6 6-6"/>',
  copy:'<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V4H4v12h4"/>',
  download:'<path d="M12 3v13m-5-5 5 5 5-5M4 17v4h16v-4"/>',
  history:'<path d="M3 11a9 9 0 1 1 2 7m-2-13v6h6m3-4v5l3 2"/>',
  redo:'<path d="M20 5v6h-6m6 0a8 8 0 1 0-3 8"/>',
  undo:'<path d="M4 5v6h6M4 11a8 8 0 1 1 3 8"/>',
  eye:'<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/>',
  close:'<path d="m6 6 12 12M18 6 6 18"/>',
  pencil:'<path d="m4 20 4-1L20 7l-3-3L5 16zM15 6l3 3"/>',
  upload:'<path d="M12 16V3m-5 5 5-5 5 5M4 17v4h16v-4"/>'
};
export const icon = (name, size=19) => `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[name] || ''}</svg>`;
export const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
export const button = (label,action,{symbol='',kind='',id='',disabled=false}={}) => `<button type="button" class="button ${kind}" data-action="${action}" ${id ? `data-id="${esc(id)}"` : ''} ${disabled ? 'disabled' : ''}>${symbol ? icon(symbol,17) : ''}<span>${label}</span></button>`;
export const input = (label,key,value,opts={}) => `<label class="field"><span>${label}</span>${opts.options ?
  `<select data-bind="${key}">${Object.entries(opts.options).map(([id,name])=>`<option value="${esc(id)}" ${id===String(value)?'selected':''}>${esc(name)}</option>`).join('')}</select>` :
  opts.area ? `<textarea data-bind="${key}" maxlength="${opts.max || 12000}" rows="${opts.rows || 4}" placeholder="${esc(opts.placeholder)}">${esc(value)}</textarea>` :
  `<input data-bind="${key}" type="${opts.type || 'text'}" value="${esc(value)}" ${opts.type==='number' ? `min="${opts.min}" max="${opts.max}" step="${opts.step || 1}"` : `maxlength="${opts.max || 200}"`} placeholder="${esc(opts.placeholder)}">`}</label>`;
export function downloadBlob(blob, name) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href=url; link.download=name; link.click();
  setTimeout(()=>URL.revokeObjectURL(url),2000);
}

// Keep anchored feedback inside the viewport, including near the last editor row.
function placeNear(box,anchor){
  const rect=anchor.getBoundingClientRect();
  const x=rect.left+(rect.width-box.offsetWidth)/2;
  const below=rect.bottom+9;
  const y=below+box.offsetHeight<=innerHeight-10?below:rect.top-box.offsetHeight-9;
  box.style.left=Math.max(10,Math.min(x,innerWidth-box.offsetWidth-10))+'px';
  box.style.top=Math.max(10,y)+'px';
}

export function confirmRemoval(anchor,title,accept){
  const prompt=document.querySelector('#remove-prompt');
  prompt.querySelector('h2').textContent=title;
  prompt.returnValue='cancel';
  const reposition=()=>placeNear(prompt,anchor);
  window.addEventListener('resize',reposition);
  const finish=value=>{
    window.removeEventListener('resize',reposition);
    prompt.onsubmit=null;
    prompt.oncancel=null;
    prompt.close(value);
    if(!anchor.isConnected)return;
    if(value==='remove')accept();
    else anchor.focus({preventScroll:true});
  };
  prompt.onsubmit=event=>{event.preventDefault();finish(event.submitter?.value || 'cancel');};
  prompt.oncancel=event=>{event.preventDefault();finish('cancel');};
  prompt.onclick=event=>{if(event.target===prompt)finish('cancel');};
  prompt.showModal();
  reposition();
}

export function setupHints(root){
  const box=document.querySelector('#tool-hint');
  const labels={
    'zoom-in':'放大预览，不改变导出字号','zoom-out':'缩小预览，不改变导出字号',
    fit:'恢复适合宽度',history:'查看或保存版本',undo:'撤销上一步编辑',redo:'重新执行已撤销的编辑',
    'fit-sheet':'切换整页和适宽预览'
  };
  let owner,timer;
  function hide(){
    clearTimeout(timer);
    owner?.removeAttribute('aria-describedby');
    owner=null;
    box.hidden=true;
  }
  function show(event){
    const el=event.target.closest('button[data-action]');
    if(!el || el.disabled || el===owner || !Object.hasOwn(labels,el.dataset.action))return;
    if(event.type==='pointerover' && event.pointerType==='touch')return;
    if(event.type==='focusin' && !el.matches(':focus-visible'))return;
    hide();
    owner=el;
    timer=setTimeout(()=>{
      if(!el.isConnected || document.querySelector('dialog[open]'))return hide();
      box.textContent=labels[el.dataset.action];
      el.setAttribute('aria-describedby',box.id);
      box.hidden=false;
      placeNear(box,el);
    },event.type==='focusin'?100:420);
  }
  for(const type of ['pointerover','focusin'])root.addEventListener(type,show);
  for(const type of ['pointerout','focusout'])root.addEventListener(type,event=>{
    if(owner?.contains(event.target) && !owner.contains(event.relatedTarget))hide();
  });
  document.addEventListener('keydown',event=>{if(event.key==='Escape')hide();});
  document.addEventListener('pointerdown',hide,true);
  document.addEventListener('scroll',hide,true);
  window.addEventListener('resize',hide);
  return hide;
}

export function watchSections(root){
  if(!('IntersectionObserver' in window))return ()=>{};
  const observer=new IntersectionObserver(entries=>{
    for(const entry of entries){
      if(!entry.isIntersecting)continue;
      observer.unobserve(entry.target);
      if(!entry.target.matches(':focus-within'))entry.target.classList.add('section-arrival');
    }
  });
  return ()=>{
    observer.disconnect();
    if(matchMedia('(prefers-reduced-motion: reduce)').matches)return;
    for(const section of root.querySelectorAll('.starters,.template-card,.library-row,.record-list .record')){
      if(section.getBoundingClientRect().top>=innerHeight)observer.observe(section);
    }
  };
}
