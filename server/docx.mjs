import {contentBlocks,headerContacts} from '../src/preview.js';
import {AlignmentType,BorderStyle,Document,Packer,Paragraph,TextRun} from 'docx';
import {normalizeDraft} from '../src/model.js';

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

export async function buildResumeDocx(input) {
  const draft=normalizeDraft(JSON.parse(JSON.stringify(input||{})));
  if(!draft||typeof draft!=='object'||!draft.profile)throw Error('简历数据无效。');
  const accent=accentOf(draft);
  const profile=draft.profile;
  const children=[];
  const contacts=headerContacts(draft).map(([,v,label])=>[label,v].filter(Boolean).join(' '));
  if(profile.name)children.push(paragraph(profile.name,{bold:true,color:accent,size:44,after:80}));
  if(contacts.length)children.push(paragraph(contacts.join('  ·  '),{color:'444444',size:19,after:180}));
  children.push(new Paragraph({spacing:{after:80},border:{bottom:{style:BorderStyle.SINGLE,size:8,color:accent}},children:[]}));
  for(const b of contentBlocks(draft)){
    if(b.heading)children.push(sectionHeading(b.heading,accent));
    if(b.title||b.date)children.push(itemHeading([b.title,b.date].filter(Boolean).join('    '),accent));
    if(b.role||b.link)children.push(paragraph([b.role,b.link].filter(Boolean).join(' · '),{color:'444444'}));
    children.push(...textParagraphs(b.text));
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
