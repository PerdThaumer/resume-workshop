import {fileURLToPath} from 'node:url';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {startServer} from './server/app.mjs';
import {normalizeBaseUrl,isLoopbackUrl} from './server/providers.mjs';

const dataDir=resolve(process.env.RESUME_DATA_DIR || fileURLToPath(new URL('./.data',import.meta.url)));
const port=Number(process.env.PORT || 4173);
const host=process.env.RESUME_HOST || '127.0.0.1';
const multiUser=/^(1|true|yes)$/i.test(process.env.RESUME_MULTI_USER || '');
const trustProxy=/^(1|true|yes)$/i.test(process.env.RESUME_TRUST_PROXY || '');
const allowedHosts=String(process.env.RESUME_ALLOWED_HOSTS||'').split(',').map(value=>value.trim()).filter(Boolean);
const masterKey=process.env.RESUME_MASTER_KEY||null;

const loopback=['127.0.0.1','localhost','::1','[::1]'].includes(host);
if (!loopback && !multiUser) {
  console.error('局域网访问必须开启本地多用户模式。请设置 RESUME_MULTI_USER=1 后重试。');
  process.exit(1);
}

let tls=null;
const certPath=process.env.RESUME_TLS_CERT;
const keyPath=process.env.RESUME_TLS_KEY;
if (Boolean(certPath)!==Boolean(keyPath)) {
  console.error('RESUME_TLS_CERT 和 RESUME_TLS_KEY 必须同时设置。');
  process.exit(1);
}
if (certPath) tls={cert:readFileSync(resolve(certPath)),key:readFileSync(resolve(keyPath))};

let platformModel=null;
const defaultBase=process.env.RESUME_DEFAULT_AI_BASE_URL||'';
const defaultModel=process.env.RESUME_DEFAULT_AI_MODEL||'';
const defaultKey=process.env.RESUME_DEFAULT_AI_API_KEY||'';
if (Boolean(defaultBase)!==Boolean(defaultModel)) {
  console.error('RESUME_DEFAULT_AI_BASE_URL 和 RESUME_DEFAULT_AI_MODEL 必须同时设置。');
  process.exit(1);
}
if (defaultBase&&defaultModel) {
  try {
    const baseUrl=normalizeBaseUrl(defaultBase);
    if (!defaultKey&&!isLoopbackUrl(baseUrl)) throw Error('非本机模型地址必须设置 RESUME_DEFAULT_AI_API_KEY。');
    platformModel={
      provider:'platform',
      name:process.env.RESUME_DEFAULT_AI_NAME||'管理员提供的智能服务',
      baseUrl,model:defaultModel,secret:defaultKey,source:'platform'
    };
  } catch (error) {
    console.error('内置默认模型配置无效：'+error.message);
    process.exit(1);
  }
}

startServer({dataDir,multiUser,port,host,allowedHosts,trustProxy,tls,masterKey,platformModel});
