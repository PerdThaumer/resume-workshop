import {extname} from 'node:path';
import {mkdir} from 'node:fs/promises';
import {writeFile,readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {
  createImportJob,getImportJob,getImportFilesWithText,updateImportJob,updateImportFile,
  setImportFileText,getEffectiveModelSettings,deleteImportJob
} from './store.mjs';
import {extractResume,modelAvailable,ProviderError} from './providers.mjs';
import {createOcrSession} from './ocr.mjs';

const MAX_FILES=40;
const MAX_FILE_BYTES=8*1024*1024;
const MAX_TOTAL_BYTES=32*1024*1024;
const TEXT_EXTENSIONS=new Set(['.txt','.md','.markdown','.json','.csv']);
const IMAGE_EXTENSIONS=new Set(['.png','.jpg','.jpeg','.webp','.gif','.bmp']);
const PDF_EXT='.pdf';
const DOCX_EXT='.docx';
const OCR_MAX_PDF_PAGES=8;
const running=new Map();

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
  return 'text';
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

export function startImport(store,userId,{files,target=''}) {
  const prepared=files;
  const job=createImportJob(store,userId,{
    fileCount:prepared.length,target:String(target||'').trim().slice(0,120),
    files:prepared.map(file=>({name:file.name,path:file.path,kind:file.kind,mime:file.mime,size:file.buffer.length}))
  });
  const dir=join(store.dataDir,'uploads',userId,job.id);
  const write=writePreparedFiles(store,userId,job.id,dir,prepared).then(()=>{
    return scheduleImport(store,userId,job.id);
  }).catch(error=>{
    updateImportJob(store,userId,job.id,{status:'failed',stage:'保存文件失败',error:error.message||'无法保存上传文件'});
  });
  return {job,write};
}

async function writePreparedFiles(store,userId,jobId,dir,prepared) {
  await mkdir(dir,{recursive:true});
  const records=getImportFilesWithText(store,userId,jobId);
  for (let index=0;index<records.length;index++) {
    const file=prepared[index];
    const ext=extname(file.name).toLowerCase().replace(/[^.a-z0-9]/g,'').slice(0,12) || '.bin';
    const storedPath=join('uploads',userId,jobId,`${String(index+1).padStart(3,'0')}${ext}`);
    await writeFile(join(store.dataDir,storedPath),file.buffer);
    updateImportFile(store,userId,records[index].id,{storedPath});
  }
}

function progressFor(index,total) {
  return Math.round(5+(index/Math.max(1,total))*55);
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

function fileSummary(file) {
  const text=String(file.extracted_text||'').trim();
  return {
    id:file.id,name:file.name,path:file.path,kind:file.kind,size:file.size,chars:text.length,
    status:file.status,error:file.error,preview:text.slice(0,600)
  };
}

export async function processImportJob(store,userId,jobId) {
  const initial=getImportJob(store,userId,jobId);
  if (!initial) return null;
  try {
    updateImportJob(store,userId,jobId,{status:'extracting',stage:'读取并识别文字',progress:3,error:''});
    let files=getImportFilesWithText(store,userId,jobId);
    let ocrSession=null;
    const ocr=async buffer=>{
      if(!ocrSession)ocrSession=await createOcrSession(store);
      return ocrSession.recognize(buffer);
    };
    try {
      for (let index=0;index<files.length;index++) {
        const record=files[index];
        if (record.status==='parsed' && record.extracted_text) continue;
        if (record.kind==='unsupported') {
          updateImportFile(store,userId,record.id,{status:'skipped',error:'暂不支持该文件类型'});
          continue;
        }
        try {
          if (!record.stored_path) throw Error('临时文件不存在。');
          const buffer=await readFile(join(store.dataDir,record.stored_path));
          const text=await extractFileText(record,buffer,ocr);
          if (text.length<15) {
            updateImportFile(store,userId,record.id,{status:'error',error:'没有提取到足够的文字。扫描版 PDF 或图片请确认内容清晰。'});
          } else {
            setImportFileText(store,userId,record.id,text);
          }
        } catch (error) {
          updateImportFile(store,userId,record.id,{status:'error',error:String(error.message||'文件解析失败').slice(0,260)});
        }
        updateImportJob(store,userId,jobId,{progress:progressFor(index+1,files.length)});
      }
    } finally {
      if(ocrSession)await ocrSession.close();
    }

    files=getImportFilesWithText(store,userId,jobId);
    const parsed=files.filter(file=>file.status==='parsed');
    const totalChars=parsed.reduce((sum,file)=>sum+String(file.extracted_text||'').length,0);
    const summaries=files.map(fileSummary);
    updateImportJob(store,userId,jobId,{totalChars,result:{files:summaries}});
    if (!parsed.length) {
      updateImportJob(store,userId,jobId,{status:'failed',stage:'没有可读文字',progress:100,error:'没有提取到可读文字。请检查扫描版 PDF 或图片是否清晰，或改用文字版文档。'});
      return getImportJob(store,userId,jobId);
    }

    const settings=getEffectiveModelSettings(store,userId);
    const needsApi=!modelAvailable(settings);
    if (!initial.consent||needsApi) {
      updateImportJob(store,userId,jobId,{status:'parsed',stage:needsApi?'等待配置模型服务':'等待确认调用模型',progress:65,result:{
        files:summaries,needsApi,awaitingConsent:!initial.consent,candidate:null,target:initial.target
      }});
      return getImportJob(store,userId,jobId);
    }

    updateImportJob(store,userId,jobId,{status:'summarizing',stage:'调用模型汇总',progress:75});
    const {candidate,usage,chunks}=await extractResume(settings,parsed,initial.target);
    updateImportJob(store,userId,jobId,{
      status:'review',stage:'待核对',progress:100,error:'',
      result:{
        files:summaries,needsApi:false,candidate,usage,chunks,target:initial.target,
        model:settings.model,provider:settings.provider
      }
    });
    return getImportJob(store,userId,jobId);
  } catch (error) {
    const message=error instanceof ProviderError ? error.message : (error.message||'导入处理失败。');
    updateImportJob(store,userId,jobId,{status:'failed',stage:'处理失败',error:String(message).slice(0,300)});
    return getImportJob(store,userId,jobId);
  }
}

export function scheduleImport(store,userId,jobId) {
  if (running.has(jobId)) return running.get(jobId);
  const promise=Promise.resolve().then(()=>processImportJob(store,userId,jobId)).finally(()=>running.delete(jobId));
  running.set(jobId,promise);
  return promise;
}

export function resumeImport(store,userId,jobId) {
  const job=getImportJob(store,userId,jobId);
  if (!job) throw Object.assign(Error('导入任务不存在。'),{status:404});
  updateImportJob(store,userId,jobId,{status:'queued',stage:'等待重试',error:'',result:{files:job.files}});
  return scheduleImport(store,userId,jobId);
}

export function removeImportJob(store,userId,jobId) {
  return deleteImportJob(store,userId,jobId);
}
