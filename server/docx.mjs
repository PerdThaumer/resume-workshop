import {AlignmentType,BorderStyle,Document,Packer,Paragraph,TextRun} from 'docx';
import {normalizeDraft,sections} from '../src/model.js';

const FONT={ascii:'Microsoft YaHei',eastAsia:'Microsoft YaHei',hAnsi:'Microsoft YaHei',cs:'Microsoft YaHei'};
const BODY_SIZE=21;
const META_SIZE=18;

function accentOf(draft) {
  const color=String(draft?.style?.color||'').replace(/^#/,'');
  return /^[\da-f]{6}$/i.test(color)?color:'164b93';
}

function run(text,{bold=false,color='222222',size=BODY_SIZE,italics=false}={}) {
  return new TextRun({text:String(text||''),bold,italics,color,size,font:FONT});
}

function paragraph(text,{bold=false,color='222222',size=BODY_SIZE,after=80,before=0,bullet=false,keepNext=false,alignment}={}) {
  if(!String(text||'').trim())return null;
  return new Paragraph({
    ...(bullet?{bullet:{level:0}}:{}),
    ...(alignment?{alignment}:{}),
    ...(keepNext?{keepNext:true}:{}),
    spacing:{after,before,line:300},
    children:[run(text,{bold,color,size})]
  });
}

function textParagraphs(text,options={}) {
  return String(text||'').split(/\r?\n/).map(line=>paragraph(line.trim(),options)).filter(Boolean);
}

function sectionHeading(title,accent) {
  return new Paragraph({
    spacing:{before:240,after:110,line:280},
    keepNext:true,
    border:{bottom:{style:BorderStyle.SINGLE,size:6,color:accent}},
    children:[run(title,{bold:true,color:accent,size:26})]
  });
}

function itemHeading(title,accent) {
  return paragraph(title,{bold:true,color:'222222',size:22,after:30,before:80,keepNext:true});
}

function itemMeta(parts) {
  const text=parts.filter(Boolean).join(' · ');
  return text?paragraph(text,{color:'666666',size:META_SIZE,after:50}):null;
}

function bullets(items) {
  return (items||[]).filter(Boolean).flatMap(item=>String(item).split(/\r?\n/)).map(item=>paragraph(item,{bullet:true,after:40}));
}

export async function buildResumeDocx(input) {
  const draft=normalizeDraft(JSON.parse(JSON.stringify(input||{})));
  if(!draft||typeof draft!=='object'||!draft.profile)throw Error('简历数据无效。');
  const accent=accentOf(draft);
  const profile=draft.profile;
  const children=[];
  const contacts=[profile.target,profile.contact,profile.links].filter(Boolean);
  if(profile.name)children.push(paragraph(profile.name,{bold:true,color:accent,size:44,after:80}));
  if(contacts.length)children.push(paragraph(contacts.join('  ·  '),{color:'444444',size:19,after:180}));
  children.push(new Paragraph({spacing:{after:80},border:{bottom:{style:BorderStyle.SINGLE,size:8,color:accent}},children:[]}));
  const visible=(draft.order||[]).filter(key=>!draft.hidden?.includes(key));
  for(const key of visible){
    if(key==='education'){
      const title=[profile.school,profile.major,profile.grade].filter(Boolean);
      if(title.length){
        children.push(sectionHeading(sections.education,accent));
        if(profile.school)children.push(itemHeading(profile.school,accent));
        if(title.length>1)children.push(paragraph([profile.major,profile.grade].filter(Boolean).join(' · '),{color:'555555',after:70}));
      }
    } else if(key==='entries'){
      const items=(draft.entries||[]).filter(item=>item.title?.trim()||item.text?.trim());
      if(items.length){
        children.push(sectionHeading(sections.entries,accent));
        for(const item of items){
          children.push(itemHeading(item.title||'经历',accent));
          children.push(itemMeta([item.organization,item.role,[item.start,item.end].filter(Boolean).join(' – ')]));
          children.push(...textParagraphs(item.text,{after:70}));
        }
      }
    } else if(key==='internship'){
      const items=(draft.internships||[]).filter(item=>item.organization?.trim()||item.text?.trim());
      if(items.length){
        children.push(sectionHeading(sections.internship,accent));
        for(const item of items){
          children.push(itemHeading(item.organization||'实习经历',accent));
          children.push(itemMeta([item.role,[item.start,item.end].filter(Boolean).join(' – ')]));
          children.push(...textParagraphs(item.text,{after:70}));
        }
      }
    } else if(key==='skills'){
      if((draft.skills||[]).length){
        children.push(sectionHeading(sections.skills,accent));
        children.push(...bullets(draft.skills));
      }
    } else if(key==='awards'){
      if((draft.awards||[]).length){
        children.push(sectionHeading(sections.awards,accent));
        children.push(...bullets(draft.awards));
      }
    } else if(key==='custom'){
      for(const item of draft.customSections||[]){
        if(!item.title?.trim()&&!item.text?.trim())continue;
        if(item.title?.trim())children.push(sectionHeading(item.title,accent));
        children.push(...textParagraphs(item.text,{after:70}));
      }
    } else if(key==='summary'){
      if(draft.summary?.trim()){
        children.push(sectionHeading(sections.summary,accent));
        children.push(...textParagraphs(draft.summary,{after:70}));
      }
    }
  }
  const documentChildren=children.filter(Boolean);
  const document=new Document({
    creator:'简历工坊',
    title:draft.name||'简历',
    description:'由简历工坊导出的可编辑 Word 简历',
    sections:[{
      properties:{
        page:{size:{width:11906,height:16838},margin:{top:1134,right:1134,bottom:1134,left:1134}}
      },
      children:documentChildren.length?documentChildren:[new Paragraph('')]
    }]
  });
  return Packer.toBuffer(document);
}
