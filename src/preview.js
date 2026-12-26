import {esc} from './ui.js';
import {sections} from './model.js';

const W = 794;
const H = 1122;
const bounded = (n,min,max,fallback) => Number.isFinite(Number(n)) ? Math.max(min,Math.min(max,Number(n))) : fallback;
export const imageData = value => /^data:image\/(?:png|jpeg|webp);base64,[a-z\d+/=]+$/i.test(value || '');

function pageHTML(resume, first) {
  const p = resume.profile;
  const {layout,color,size,leading} = resume.style;
  const accent = /^#[\da-f]{6}$/i.test(color) ? color : '#23483d';
  const contacts = [['target',p.target],['contact',p.contact],['links',p.links]].filter(([,value])=>value?.trim());
  return `<article class="resume-page layout-${['clean','columns','portfolio'].includes(layout)?layout:'clean'}" style="--accent:${accent};--resume-size:${bounded(size,10,22,14)}px;--resume-leading:${bounded(leading,1.15,2.2,1.55)}">
    <div class="page-body">${first && (p.name || contacts.length) ? `<header class="resume-header" data-section="profile">${p.name ? `<h1>${esc(p.name)}</h1>` : ''}<div class="resume-contacts">${contacts.map(([kind,value])=>`<p class="resume-${kind}">${kind==='links' && layout==='portfolio'?'<strong>作品集</strong> ':''}${esc(value)}</p>`).join('')}</div></header>` : ''}</div></article>`;
}
function contentBlocks(resume) {
  const p = resume.profile;
  const internships=(resume.internships||[]).map(item=>({
    ...item,title:item.organization||'',meta:[item.role,[item.start,item.end].filter(Boolean).join(' – ')].filter(Boolean).join(' · ')
  }));
  const content = {
    education:[{title:p.school,text:[p.major,p.grade].filter(Boolean).join('　')}],
    entries:resume.entries,
    internship:internships,
    skills:[{text:(resume.skills||[]).join('\n')}],
    awards:[{text:(resume.awards||[]).join('\n')}],
    summary:[{text:resume.summary}]
  };
  return resume.order.filter(key=>!resume.hidden.includes(key)).flatMap(key=>{
    if(key==='custom'){
      return (resume.customSections||[]).filter(item=>item.title?.trim()||item.text?.trim()).map(item=>({
        key,id:item.id,heading:item.title,title:'',text:item.text,meta:''
      }));
    }
    return (content[key] || []).filter(item=>item.title?.trim() || item.text?.trim()).map((item,i)=>({
      key, id:item.id, heading:i===0?sections[key]:'', title:item.title, text:item.text,
      meta:item.meta??[item.organization,item.role,[item.start,item.end].filter(Boolean).join(' – ')].filter(Boolean).join(' · ')
    }));
  });
}
export function hasPreviewContent(resume) {
  if (!resume) return false;
  const profile=resume.profile??{};
  return [profile.name,profile.target,profile.contact,profile.links]
      .some(value=>String(value??'').trim())
    || Boolean(resume.shapes?.length) || contentBlocks(resume).length>0;
}
function blockShell({key,id,heading,title,meta}) {
  const element = document.createElement('div');
  element.className='resume-block';
  element.dataset.section=key;
  if(id)element.dataset.entry=id;
  element.innerHTML=`${heading ? `<h2>${esc(heading)}</h2>` : ''}${title?.trim() ? `<h3>${esc(title)}</h3>` : ''}${meta?.trim()?`<p class="resume-entry-meta">${esc(meta)}</p>`:''}<p></p>`;
  return element;
}
function shapeNode(shape) {
  const element = document.createElement('div');
  const type = ['text','image','rect','line'].includes(shape.type) ? shape.type : 'text';
  element.className='resume-shape shape-'+type;
  element.dataset.shape=shape.id;
  Object.assign(element.style,{left:shape.x+'px',top:shape.y+'px',width:shape.w+'px',height:shape.h+'px'});
  if (type==='text') element.textContent=shape.text;
  if (type==='image' && imageData(shape.src)) {
    const img = document.createElement('img');
    img.src=shape.src; img.alt=''; element.append(img);
  }
  return element;
}
const intersects = (a,b) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;

export function paginate(resume) {
  const measure=document.createElement('div');
  measure.className='measure';
  const pages=document.createElement('div');
  pages.className='print-pages';
  measure.append(pages);
  document.body.append(measure);
  try {
  const warnings=new Set();
  const appendPage=()=>{
    pages.insertAdjacentHTML('beforeend',pageHTML(resume,!pages.children.length));
    return pages.lastElementChild.firstElementChild;
  };
  let body=appendPage();
  const fits=()=>body.scrollHeight <= body.clientHeight+1;
  if (!fits()) warnings.add('首页资料过长，请缩短后再导出。');
  for (const block of contentBlocks(resume)) {
    let chars=Array.from(block.text || '');
    let next={...block};
    do {
      const node=blockShell(next);
      const paragraph=node.lastElementChild;
      const setText=count=>{paragraph.hidden=count===0; paragraph.textContent=chars.slice(0,count).join('');};
      const wasEmpty=!body.childElementCount;
      body.append(node);
      setText(chars.length);
      if (fits()) break;
      let low=0, high=chars.length;
      while (low<high) {
        const mid=Math.ceil((low+high)/2);
        setText(mid);
        if (fits()) low=mid; else high=mid-1;
      }
      // Keep a heading with at least two lines of its paragraph when possible.
      setText(low);
      const singleLine=low && paragraph.offsetHeight<=parseFloat(getComputedStyle(paragraph).lineHeight)+1;
      if ((!low || (next.heading || next.title) && singleLine) && !wasEmpty) {
        node.remove();
        body=appendPage();
        continue;
      }
      if (!low) {warnings.add('某段文字无法排入纸面。'); break;}
      const excerpt=chars.slice(0,low);
      if (/^[\x00-\x7F]+$/.test(excerpt.slice(-12).join('')) && /[a-z\d]/i.test(chars[low] || '')) {
        const boundary=excerpt.join('').search(/\s\S*$/);
        if (boundary >= excerpt.length-24 && boundary>0) low=boundary+1;
      }
      setText(low);
      chars=chars.slice(low);
      next={...block,heading:'',title:''};
      body=appendPage();
    } while (true);
  }
  resume.shapes.forEach((shape,i)=>{
    const page=pages.children[shape.page-1];
    if (!page || shape.x<0 || shape.y<0 || shape.x+shape.w>W || shape.y+shape.h>H) {
      warnings.add(`图形 ${i+1} 超出页面或所在页已不存在。`);
    }
    if (!page) return;
    const node=shapeNode(shape);
    page.append(node);
    const area=node.getBoundingClientRect();
    if ([...page.querySelectorAll('.page-body h1,.page-body h2,.page-body h3,.page-body p:not([hidden])')].some(el=>{
      const range=document.createRange();
      range.selectNodeContents(el);
      return [...range.getClientRects()].some(rect=>intersects(area,rect));
    })) warnings.add(`图形 ${i+1} 可能遮挡正文。`);
    if (shape.type==='text' && node.scrollHeight>node.clientHeight+1) warnings.add(`图形 ${i+1} 的文本框高度不足。`);
  });
  return {pages, warnings:[...warnings], count:pages.childElementCount};
  } finally {
    measure.remove();
  }
}

export function showPages(container, result, zoom=1) {
  const style=getComputedStyle(container);
  const available=container.clientWidth-parseFloat(style.paddingLeft)-parseFloat(style.paddingRight);
  const width=Math.min(W,Math.max(160,available-2))*zoom;
  const scale=width/W;
  container.replaceChildren(...[...result.pages.children].map((page,index)=>{
    const wrapper=document.createElement('div');
    wrapper.className='page-wrap';
    wrapper.style.width=width+'px';
    wrapper.innerHTML=`<div class="paper-frame" style="height:${H*scale}px"><div style="transform:scale(${scale});transform-origin:top left"></div></div><p class="page-number">第 ${index+1} 页</p>`;
    const visible=page.cloneNode(true);
    wrapper.querySelector('.paper-frame > div').append(visible);
    return wrapper;
  }));
}
