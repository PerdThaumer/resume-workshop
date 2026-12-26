import {extname} from 'node:path';
import {homedir} from 'node:os';
import {join} from 'node:path';
import {createOcrSession} from './ocr.mjs';

const MAX_FILES=40;
const MAX_FILE_BYTES=8*1024*1024;
const MAX_TOTAL_BYTES=32*1024*1024;
const TEXT_EXTENSIONS=new Set(['.txt','.md','.markdown','.json','.csv']);
const IMAGE_EXTENSIONS=new Set(['.png','.jpg','.jpeg','.webp','.gif','.bmp']);
const PDF_EXT='.pdf';
const DOCX_EXT='.docx';
const OCR_MAX_PDF_PAGES=8;
let busy=false;

function cleanPath(value) {
  return String(value||'').replace(/\\/g,'/').replace(/^\/+/,'').replace(/\/{2,}/g,'/').slice(0,600);
}

function extensionOf(file) {
  const source=String(file.path||file.name||'');
  const name=source.split('/').pop();
  return extname(name).toLowerCase();
}

function kindFor(file) {
  const ext=extensionOf(file);
  if (ext===PDF_EXT) return 'pdf';
  if (ext===DOCX_EXT) return 'docx';
  if (TEXT_EXTENSIONS.has(ext)) return 'text';
  if (IMAGE_EXTENSIONS.has(ext)) return 'image';
  if (['.doc','.ppt','.pptx','.xls','.xlsx','.zip','.rar','.7z'].includes(ext)) return 'unsupported';
  return 'unsupported';
}

function assertNotSkipped(file) {
  const path=cleanPath(file.path||file.name);
  const parts=path.split('/');
  if (parts.some(part=>part==='.git'||part==='node_modules'||part==='.DS_Store')) return true;
  return parts.some(part=>part.startsWith('.') && part!=='.');
}

function decodeFile(file,index) {
  const data=String(file.data||'').replace(/^data:[^;]+;base64,/,'');
  if (!data) throw Object.assign(Error(`第 ${index+1} 个文件没有内容。`),{status:400});
  const buffer=Buffer.from(data,'base64');
  if (!buffer.length) throw Object.assign(Error(`第 ${index+1} 个文件为空或无法读取。`),{status:400});
  if (buffer.length>MAX_FILE_BYTES) throw Object.assign(Error(`文件 ${file.name} 超过 8 MB，暂不支持。`),{status:413});
  return buffer;
}

export function validateUploadFiles(input) {
  if (!Array.isArray(input) || !input.length) throw Object.assign(Error('请选择至少一个文件。'),{status:400});
  if (input.length>MAX_FILES) throw Object.assign(Error(`一次最多导入 ${MAX_FILES} 个文件。`),{status:413});
  const files=[];
  let total=0;
  for (let index=0;index<input.length;index++) {
    const raw=input[index];
    if (!raw || typeof raw!=='object') throw Object.assign(Error('文件数据格式无效。'),{status:400});
    const name=cleanPath(raw.name||raw.path||'未命名文件').split('/').pop().slice(0,200) || `文件-${index+1}`;
    const path=cleanPath(raw.path||name) || name;
    if (assertNotSkipped({path})) continue;
    const buffer=decodeFile(raw,index);
    total+=buffer.length;
    if (total>MAX_TOTAL_BYTES) throw Object.assign(Error('本次选择的文件总大小超过 32 MB。'),{status:413});
    files.push({name,path,kind:kindFor({name,path}),mime:String(raw.type||''),buffer});
  }
  if (!files.length) throw Object.assign(Error('没有可以导入的文件。'),{status:400});
  return files;
}

const radicalMap={'⻚':'页','⻅':'见','⻓':'长','⻔':'门','⻢':'马','⻛':'风','⻜':'飞','⻥':'鱼','⻦':'鸟','⻩':'黄','⻬':'齐','⻰':'龙','⻳':'龟','⺠':'民','⺟':'母','⺩':'王','⺮':'竹','⺶':'羊','⻨':'麦','⻤':'鬼'};
function normalizeCjk(value) {
  return String(value).replace(/[\u2E80-\u2EFF\u2F00-\u2FDF\uF900-\uFAFF]|[\u{2F800}-\u{2FA1F}]/gu,char=>radicalMap[char]||char.normalize('NFKC'));
}
function cleanText(text) {
  return normalizeCjk(String(text||''))
    .replace(/\r\n/g,'\n').replace(/\u0000/g,'')
    .replace(/^--\s*\d+\s+of\s+\d+\s*--$/gim,'')
    .replace(/[ \t]+\n/g,'\n').replace(/\n{4,}/g,'\n\n\n').trim();
}
function cleanOcrText(text) {
  let value=cleanText(text);
  let previous;
  do {
    previous=value;
    value=value.replace(/([\u3400-\u9fff])\s+(?=[\u3400-\u9fff])/g,'$1');
  } while(value!==previous);
  return value
    .replace(/([\u3400-\u9fff])\s*,\s*(?=[\u3400-\u9fff])/g,'$1，')
    .replace(/([\u3400-\u9fff])\s*:\s*(?=[\u3400-\u9fff])/g,'$1：')
    .replace(/([\u3400-\u9fff])\s*;\s*(?=[\u3400-\u9fff])/g,'$1；')
    .replace(/\s+([，。；：、！？])/g,'$1')
    .replace(/([，。；：、！？])\s+/g,'$1')
    .replace(/[ \t]+/g,' ')
    .trim();
}

function decodeText(buffer) {
  const utf8=new TextDecoder('utf-8',{fatal:false}).decode(buffer);
  const replacements=(utf8.match(/\uFFFD/g)||[]).length;
  if (replacements>Math.max(3,utf8.length*0.005)) {
    try {return new TextDecoder('gb18030',{fatal:false}).decode(buffer);} catch {}
  }
  return utf8;
}

export async function extractFileText(file,buffer,ocr=null) {
  const ext=extensionOf({name:file.name,path:file.path});
  if (file.kind==='unsupported') throw Error('暂不支持该文件类型。');
  if (file.kind==='image') {
    if (!ocr) throw Error('图片需要 OCR 才能读取文字。');
    const text=cleanOcrText(await ocr(buffer));
    if (text.length<10) throw Error('图片中没有识别到足够的文字。');
    return text;
  }
  if (ext===PDF_EXT) {
    if (buffer.subarray(0,5).toString()!=='%PDF-') throw Error('PDF 文件格式无效。');
    const {PDFParse}=await import('pdf-parse');
    const parser=new PDFParse({data:buffer});
    try {
      const result=await parser.getText();
      const text=cleanText(result.text);
      if (text.length>=15 || !ocr) return text;
      const shots=await parser.getScreenshot({scale:1.6,first:OCR_MAX_PDF_PAGES});
      const pages=Array.isArray(shots.pages)?shots.pages:[];
      const parts=[];
      for(const page of pages){
        if (!page?.data) continue;
        const recognized=cleanOcrText(await ocr(page.data));
        if (recognized) parts.push(recognized);
      }
      return parts.join('\n\n').trim();
    } finally {
      try {await parser.destroy();} catch {}
    }
  }
  if (ext===DOCX_EXT) {
    if (buffer.subarray(0,2).toString()!=='PK') throw Error('Word 文件格式无效。');
    const module=await import('mammoth');
    const mammoth=module.default || module;
    const result=await mammoth.extractRawText({buffer});
    return cleanText(result.value);
  }
  if (file.kind==='text') {
    const text=cleanText(decodeText(buffer));
    if (ext==='.json') {
      try {return JSON.stringify(JSON.parse(text),null,2);} catch {}
    }
    return text;
  }
  throw Error('暂不支持该文件类型。');
}


export async function parseFile(input){
  if(busy)throw Error('正在解析其他文件，请稍后重试。');
  const [file]=validateUploadFiles([input]);
  let worker;
  busy=true;
  try{
    const text=await extractFileText(file,file.buffer,async bytes=>{
      worker??=await createOcrSession({dataDir:join(homedir(),'.resume-ocr')});
      return worker.recognize(bytes);
    });
    if(!text.trim())throw Error('未识别到文字');
    return {name:file.name,text:text.slice(0,50000),truncated:text.length>50000};
  }finally{busy=false;await worker?.close();}
}
