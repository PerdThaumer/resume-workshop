import {DatabaseSync} from 'node:sqlite';
import {randomBytes,randomUUID,createCipheriv,createDecipheriv,createHash,scryptSync,timingSafeEqual} from 'node:crypto';
import {mkdirSync,readFileSync,writeFileSync,existsSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {initial} from '../src/model.js';
import {modelAvailable} from './providers.mjs';

const now = () => new Date().toISOString();
const LOCAL_USER = {id:'local-user',username:'local',name:'本机用户'};
const dbSchema = `
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;
  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    username TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    password_hash TEXT,
    created_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at TEXT NOT NULL,
    created_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS workspaces (
    user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    data TEXT NOT NULL,
    revision TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS model_settings (
    user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    provider TEXT NOT NULL,
    base_url TEXT NOT NULL,
    model TEXT NOT NULL,
    key_cipher TEXT,
    key_last4 TEXT,
    updated_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS import_jobs (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    status TEXT NOT NULL,
    stage TEXT NOT NULL DEFAULT '',
    progress INTEGER NOT NULL DEFAULT 0,
    file_count INTEGER NOT NULL DEFAULT 0,
    total_chars INTEGER NOT NULL DEFAULT 0,
    target TEXT NOT NULL DEFAULT '',
    error TEXT NOT NULL DEFAULT '',
    result TEXT NOT NULL DEFAULT '',
    consent INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS import_files (
    id TEXT PRIMARY KEY,
    job_id TEXT NOT NULL REFERENCES import_jobs(id) ON DELETE CASCADE,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    path TEXT NOT NULL,
    kind TEXT NOT NULL DEFAULT '',
    mime TEXT NOT NULL DEFAULT '',
    size INTEGER NOT NULL DEFAULT 0,
    chars INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'pending',
    error TEXT NOT NULL DEFAULT '',
    stored_path TEXT NOT NULL DEFAULT '',
    extracted_text TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_import_jobs_user_created ON import_jobs(user_id, created_at DESC);
  CREATE INDEX IF NOT EXISTS idx_import_files_job ON import_files(job_id);
`;

function ensureColumn(db,table,column,definition) {
  const columns=db.prepare(`PRAGMA table_info(${table})`).all();
  if(!columns.some(item=>item.name===column))db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
}

export function createStore({dataDir,multiUser=false,masterKey=null}={}) {
  if (!dataDir) throw Error('缺少本地数据目录。');
  mkdirSync(dataDir,{recursive:true});
  const db = new DatabaseSync(join(dataDir,'resume-workshop.db'));
  db.exec(dbSchema);
  ensureColumn(db,'import_jobs','consent','INTEGER NOT NULL DEFAULT 0');
  const secret=loadMasterKey(dataDir,masterKey);
  const store = {db,dataDir,multiUser,masterKey:secret};

  if (!multiUser) {
    const existing = db.prepare('SELECT * FROM users WHERE id=?').get(LOCAL_USER.id);
    if (!existing) {
      db.prepare('INSERT INTO users (id,username,name,password_hash,created_at) VALUES (?,?,?,?,?)')
        .run(LOCAL_USER.id,LOCAL_USER.username,LOCAL_USER.name,null,now());
    }
  }
  return store;
}

function decodeMasterKey(value) {
  if (Buffer.isBuffer(value)) {
    if (value.length!==32) throw Error('RESUME_MASTER_KEY 必须是 32 字节密钥。');
    return value;
  }
  const text=String(value||'').trim();
  if (/^[a-f0-9]{64}$/i.test(text)) return Buffer.from(text,'hex');
  const key=Buffer.from(text,'base64');
  if (key.length!==32) throw Error('RESUME_MASTER_KEY 必须是 Base64 或 64 位十六进制形式的 32 字节密钥。');
  return key;
}
function loadMasterKey(dataDir,provided=null) {
  if (provided) return decodeMasterKey(provided);
  const file = join(dataDir,'master.key');
  if (existsSync(file)) {
    const value = Buffer.from(readFileSync(file,'utf8').trim(),'base64');
    if (value.length !== 32) throw Error('本地密钥文件损坏。请恢复数据目录中的 master.key。');
    return value;
  }
  const key = randomBytes(32);
  writeFileSync(file,key.toString('base64'),{encoding:'utf8',mode:0o600});
  return key;
}

export function closeStore(store) {
  try {store.db.close();} catch {}
}

export function hasUsers(store) {
  return Number(store.db.prepare('SELECT COUNT(*) AS count FROM users WHERE password_hash IS NOT NULL').get().count) > 0;
}

export function listUsers(store) {
  return store.db.prepare('SELECT id,username,name,created_at FROM users ORDER BY created_at').all();
}

export function createUser(store,{username,name,password}) {
  const id=randomUUID();
  const hash=hashPassword(password);
  store.db.prepare('INSERT INTO users (id,username,name,password_hash,created_at) VALUES (?,?,?,?,?)')
    .run(id,username,name,hash,now());
  return {id,username,name,created_at:now()};
}

export function authenticateUser(store,username,password) {
  const user=store.db.prepare('SELECT * FROM users WHERE username=?').get(username);
  if (!user || !user.password_hash || !verifyPassword(password,user.password_hash)) return null;
  return {id:user.id,username:user.username,name:user.name};
}

export function getUser(store,id) {
  const user=store.db.prepare('SELECT id,username,name,created_at FROM users WHERE id=?').get(id);
  return user || null;
}

export function getLocalUser() {
  return {...LOCAL_USER};
}

function hashPassword(password) {
  const salt=randomBytes(16);
  const hash=scryptSync(password,salt,64);
  return `scrypt$${salt.toString('base64')}$${hash.toString('base64')}`;
}

function verifyPassword(password,stored) {
  try {
    const [method,salt,hash]=String(stored).split('$');
    if (method!=='scrypt') return false;
    const expected=Buffer.from(hash,'base64');
    const actual=scryptSync(password,Buffer.from(salt,'base64'),expected.length);
    return actual.length===expected.length && timingSafeEqual(actual,expected);
  } catch {return false;}
}

export function createSession(store,userId,days=30) {
  const token=randomBytes(32).toString('base64url');
  const tokenHash=createHash('sha256').update(token).digest('hex');
  const expiresAt=new Date(Date.now()+days*86400000).toISOString();
  store.db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(now());
  store.db.prepare('INSERT INTO sessions (token_hash,user_id,expires_at,created_at) VALUES (?,?,?,?)')
    .run(tokenHash,userId,expiresAt,now());
  return {token,expiresAt};
}

export function getSessionUser(store,token) {
  if (!token) return null;
  const tokenHash=createHash('sha256').update(token).digest('hex');
  const row=store.db.prepare('SELECT u.id,u.username,u.name,u.created_at,s.expires_at FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=?').get(tokenHash);
  if (!row) return null;
  if (row.expires_at < now()) {
    store.db.prepare('DELETE FROM sessions WHERE token_hash=?').run(tokenHash);
    return null;
  }
  return {id:row.id,username:row.username,name:row.name,created_at:row.created_at};
}

export function deleteSession(store,token) {
  if (!token) return;
  const tokenHash=createHash('sha256').update(token).digest('hex');
  store.db.prepare('DELETE FROM sessions WHERE token_hash=?').run(tokenHash);
}

const WORKSPACE_PREFIX='enc:v1:';
function encodeWorkspace(store,data) {
  return WORKSPACE_PREFIX+encryptSecret(store,JSON.stringify(data));
}
function decodeWorkspace(store,stored) {
  const value=String(stored||'');
  if (value.startsWith(WORKSPACE_PREFIX)) {
    try {
      return JSON.parse(decryptSecret(store,value.slice(WORKSPACE_PREFIX.length)));
    } catch {
      throw Error('工作区数据无法解密。请确认 RESUME_MASTER_KEY 与数据加密时使用的主密钥一致。');
    }
  }
  try {
    return JSON.parse(value);
  } catch {
    throw Error('工作区数据格式损坏，无法读取。');
  }
}
function rowToWorkspace(store,row) {
  if (!row) return null;
  return {data:decodeWorkspace(store,row.data),revision:row.revision,updatedAt:row.updated_at};
}

export function getWorkspace(store,userId) {
  let row=store.db.prepare('SELECT data,revision,updated_at FROM workspaces WHERE user_id=?').get(userId);
  if (!row) {
    const data=initial();
    const revision=randomUUID();
    const at=now();
    const encoded=encodeWorkspace(store,data);
    store.db.prepare('INSERT INTO workspaces (user_id,data,revision,updated_at) VALUES (?,?,?,?)')
      .run(userId,encoded,revision,at);
    row={data:encoded,revision,updated_at:at};
  }
  return rowToWorkspace(store,row);
}

export function saveWorkspace(store,userId,data,revision) {
  if (!data || typeof data!=='object' || !Array.isArray(data.drafts) || !Array.isArray(data.library) || !Array.isArray(data.custom)) {
    throw Object.assign(Error('工作区数据格式无效。'),{status:400});
  }
  delete data.revision;
  const encoded=encodeWorkspace(store,data);
  const current=store.db.prepare('SELECT revision FROM workspaces WHERE user_id=?').get(userId);
  if (!current) {
    const next=randomUUID();
    const at=now();
    store.db.prepare('INSERT INTO workspaces (user_id,data,revision,updated_at) VALUES (?,?,?,?)')
      .run(userId,encoded,next,at);
    return {revision:next,updatedAt:at};
  }
  if (current.revision!==revision) {
    return {conflict:true,revision:current.revision};
  }
  const next=randomUUID();
  const at=now();
  store.db.prepare('UPDATE workspaces SET data=?,revision=?,updated_at=? WHERE user_id=?')
    .run(encoded,next,at,userId);
  return {revision:next,updatedAt:at};
}

export function encryptSecret(store,value) {
  const iv=randomBytes(12);
  const cipher=createCipheriv('aes-256-gcm',store.masterKey,iv);
  const encrypted=Buffer.concat([cipher.update(String(value),'utf8'),cipher.final()]);
  return JSON.stringify({v:1,iv:iv.toString('base64'),tag:cipher.getAuthTag().toString('base64'),data:encrypted.toString('base64')});
}

export function decryptSecret(store,stored) {
  if (!stored) return '';
  try {
    const value=JSON.parse(stored);
    if (value.v!==1) throw Error();
    const decipher=createDecipheriv('aes-256-gcm',store.masterKey,Buffer.from(value.iv,'base64'));
    decipher.setAuthTag(Buffer.from(value.tag,'base64'));
    return Buffer.concat([decipher.update(Buffer.from(value.data,'base64')),decipher.final()]).toString('utf8');
  } catch {
    throw Error('API Key 无法解密，请在设置中重新填写。');
  }
}

export function getModelSettings(store,userId,{secret=false}={}) {
  const row=store.db.prepare('SELECT * FROM model_settings WHERE user_id=?').get(userId);
  if (!row) {
    return {
      provider:'deepseek',baseUrl:'https://api.deepseek.com',model:'deepseek-chat',
      configured:false,hasKey:false,keyLast4:'',secret:''
    };
  }
  return {
    provider:row.provider,baseUrl:row.base_url,model:row.model,
    configured:Boolean(row.key_cipher),hasKey:Boolean(row.key_cipher),keyLast4:row.key_last4||'',
    secret:secret ? decryptSecret(store,row.key_cipher) : undefined
  };
}

export function getEffectiveModelSettings(store,userId) {
  const own=getModelSettings(store,userId,{secret:true});
  if (modelAvailable(own)) return {...own,source:'user'};
  if (store.platformModel && modelAvailable(store.platformModel)) return {...store.platformModel,source:'platform'};
  return {...own,source:'none'};
}

export function saveModelSettings(store,userId,{provider,baseUrl,model,apiKey}) {
  const previous=store.db.prepare('SELECT * FROM model_settings WHERE user_id=?').get(userId);
  const typedKey=typeof apiKey==='string' ? apiKey.trim() : '';
  const sameTarget=Boolean(previous && previous.provider===provider && previous.base_url===baseUrl);
  const key=typedKey || (sameTarget ? decryptSecret(store,previous.key_cipher) : '');
  const cipher=key ? encryptSecret(store,key) : null;
  const last4=key ? key.slice(-4) : '';
  store.db.prepare(`INSERT INTO model_settings (user_id,provider,base_url,model,key_cipher,key_last4,updated_at)
    VALUES (?,?,?,?,?,?,?)
    ON CONFLICT(user_id) DO UPDATE SET provider=excluded.provider,base_url=excluded.base_url,model=excluded.model,
      key_cipher=excluded.key_cipher,key_last4=excluded.key_last4,updated_at=excluded.updated_at`)
    .run(userId,provider,baseUrl,model,cipher,last4,now());
  return getModelSettings(store,userId);
}

export function clearModelKey(store,userId) {
  store.db.prepare('UPDATE model_settings SET key_cipher=NULL,key_last4=\'\',updated_at=? WHERE user_id=?').run(now(),userId);
  return getModelSettings(store,userId);
}

export function createImportJob(store,userId,{fileCount,target='',files=[]}) {
  const id=randomUUID();
  const at=now();
  store.db.prepare('INSERT INTO import_jobs (id,user_id,status,stage,progress,file_count,target,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?)')
    .run(id,userId,'queued','等待处理',0,fileCount,target,at,at);
  for (const file of files) {
    store.db.prepare(`INSERT INTO import_files (id,job_id,user_id,name,path,kind,mime,size,status,created_at)
      VALUES (?,?,?,?,?,?,?,?,?,?)`)
      .run(randomUUID(),id,userId,file.name,file.path,file.kind,file.mime,file.size,'pending',at);
  }
  return getImportJob(store,userId,id);
}

function parseResult(row) {
  let result={};
  try {result=row.result ? JSON.parse(row.result) : {};} catch {result={};}
  return result;
}

export function getImportJob(store,userId,id) {
  const row=store.db.prepare('SELECT * FROM import_jobs WHERE id=? AND user_id=?').get(id,userId);
  if (!row) return null;
  const files=store.db.prepare(`SELECT id,name,path,kind,mime,size,chars,status,error,created_at
    FROM import_files WHERE job_id=? AND user_id=? ORDER BY rowid`).all(id,userId);
  return {
    id:row.id,userId:row.user_id,status:row.status,stage:row.stage,progress:row.progress,
    fileCount:row.file_count,totalChars:row.total_chars,target:row.target,error:row.error,
    consent:Boolean(row.consent),result:parseResult(row),files,createdAt:row.created_at,updatedAt:row.updated_at
  };
}

export function getImportFilesWithText(store,userId,jobId) {
  return store.db.prepare('SELECT * FROM import_files WHERE job_id=? AND user_id=? ORDER BY rowid').all(jobId,userId);
}

export function listImportJobs(store,userId,limit=8) {
  const rows=store.db.prepare('SELECT * FROM import_jobs WHERE user_id=? ORDER BY created_at DESC LIMIT ?').all(userId,limit);
  return rows.map(row=>({
    id:row.id,status:row.status,stage:row.stage,progress:row.progress,fileCount:row.file_count,
    totalChars:row.total_chars,target:row.target,error:row.error,consent:Boolean(row.consent),result:parseResult(row),
    createdAt:row.created_at,updatedAt:row.updated_at
  }));
}

export function updateImportJob(store,userId,id,patch) {
  const fields=[];
  const values=[];
  for (const [key,column] of Object.entries({status:'status',stage:'stage',progress:'progress',totalChars:'total_chars',error:'error',result:'result'})) {
    if (patch[key]!==undefined) {fields.push(column+'=?');values.push(key==='result'?JSON.stringify(patch[key]):patch[key]);}
  }
  fields.push('updated_at=?');values.push(now(),id,userId);
  store.db.prepare(`UPDATE import_jobs SET ${fields.join(',')} WHERE id=? AND user_id=?`).run(...values);
  return getImportJob(store,userId,id);
}

export function authorizeImportJob(store,userId,id) {
  store.db.prepare('UPDATE import_jobs SET consent=1,updated_at=? WHERE id=? AND user_id=?').run(now(),id,userId);
  return getImportJob(store,userId,id);
}

export function updateImportFile(store,userId,id,patch) {
  const fields=[];
  const values=[];
  for (const [key,column] of Object.entries({status:'status',error:'error',chars:'chars',kind:'kind',storedPath:'stored_path',extractedText:'extracted_text'})) {
    if (patch[key]!==undefined) {fields.push(column+'=?');values.push(patch[key]);}
  }
  if (!fields.length) return;
  values.push(id,userId);
  store.db.prepare(`UPDATE import_files SET ${fields.join(',')} WHERE id=? AND user_id=?`).run(...values);
}

export function setImportFileText(store,userId,id,text) {
  store.db.prepare('UPDATE import_files SET extracted_text=?, chars=?, status=?, error=\'\' WHERE id=? AND user_id=?')
    .run(text,text.length,'parsed',id,userId);
}

export function deleteImportJob(store,userId,id) {
  const job=store.db.prepare('SELECT id FROM import_jobs WHERE id=? AND user_id=?').get(id,userId);
  if (!job) return false;
  store.db.prepare('DELETE FROM import_jobs WHERE id=? AND user_id=?').run(id,userId);
  const dir=join(store.dataDir,'uploads',userId,id);
  try {rmSync(dir,{recursive:true,force:true});} catch {}
  return true;
}

export function markStaleImports(store) {
  store.db.prepare("UPDATE import_jobs SET status='failed',stage='已中断',error='应用重启前任务未完成，请重试。',updated_at=? WHERE status IN ('queued','extracting','summarizing')")
    .run(now());
}
