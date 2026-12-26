import {createRequire} from 'node:module';
import {copyFileSync,existsSync,mkdirSync} from 'node:fs';
import {join} from 'node:path';
import {createWorker} from 'tesseract.js';

const require=createRequire(import.meta.url);
const languagePackages={
  chi_sim:require('@tesseract.js-data/chi_sim'),
  eng:require('@tesseract.js-data/eng')
};

function sourceFile(code) {
  const pkg=languagePackages[code];
  const bestInt=join(pkg.langPath,'..','4.0.0_best_int',`${code}.traineddata.gz`);
  const file=existsSync(bestInt)?bestInt:join(pkg.langPath,`${code}.traineddata.gz`);
  if(!existsSync(file))throw Error(`缺少 OCR 语言文件：${code}`);
  return file;
}

export function ensureOcrLanguages(dataDir) {
  const target=join(dataDir,'ocr-lang');
  mkdirSync(target,{recursive:true});
  for(const code of Object.keys(languagePackages)){
    const destination=join(target,`${code}.traineddata.gz`);
    if(!existsSync(destination))copyFileSync(sourceFile(code),destination);
  }
  return target;
}

export async function createOcrSession(store) {
  const langPath=ensureOcrLanguages(store.dataDir);
  const cachePath=join(store.dataDir,'ocr-cache');
  mkdirSync(cachePath,{recursive:true});
  const options={langPath,cachePath,gzip:true};
  const worker=await createWorker('chi_sim',1,options);
  let english;
  return {
    async recognize(buffer) {
      const result=await worker.recognize(buffer);
      const text=String(result?.data?.text||'');
      if(/[\u3400-\u9fff]/.test(text))return text;
      english??=await createWorker('eng',1,options);
      const alternate=await english.recognize(buffer);
      return alternate.data.confidence>result.data.confidence?alternate.data.text:text;
    },
    async close() {
      try {await worker.terminate();await english?.terminate();} catch {}
    }
  };
}
