import {DatabaseSync} from 'node:sqlite';
import {randomBytes,createHash,scrypt,timingSafeEqual,createCipheriv,createDecipheriv} from 'node:crypto';
import {promisify} from 'node:util';
import {homedir} from 'node:os';
import {join} from 'node:path';

const derive=promisify(scrypt);
const token=()=>randomBytes(32).toString('hex');
const digest=s=>createHash('sha256').update(s).digest('hex');
// Preserve the original 64-byte verifier. The extra 32 bytes never enter the users table.
const hash=(password,salt)=>derive(password,salt,96,{N:32768,r:8,p:3,maxmem:64*1024*1024});
function seal(key,context,plain){
  const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',key,iv);
  cipher.setAAD(Buffer.from(context));
  const body=Buffer.concat([cipher.update(plain),cipher.final()]);
  return Buffer.concat([iv,cipher.getAuthTag(),body]);
}
function unseal(key,context,blob){
  const cipher=createDecipheriv('aes-256-gcm',key,blob.subarray(0,12));
  cipher.setAAD(Buffer.from(context));
  cipher.setAuthTag(blob.subarray(12,28));
  return Buffer.concat([cipher.update(blob.subarray(28)),cipher.final()]);
}
const validKey=k=>typeof k==='string'&&/^[!-~]{6,1024}$/.test(k);
const validModel=m=>typeof m==='string'&&/^[\w.-]{1,100}$/.test(m);
const providers=new Map([['DeepSeek','https://api.deepseek.com/chat/completions'],['OpenAI','https://api.openai.com/v1/chat/completions']]);
const prompts=new Map(Object.entries({
  interview:`你是简历访谈编辑。输入是 JSON。用户无需先准备材料或岗位。根据原稿、已确认的方向和用户回答，一边访谈一边成稿。用户回答、原稿、资料是事实来源，助手的问题、建议和未确认的方向都不是事实。
每轮只问一个容易回答的具体问题，优先从最近的课程、小事、工具或协作切入，再根据回答追问个人行动、方法、可验证结果。不要一次索要整段经历、简历或职位描述。不要重复问已回答或跳过的内容。如果没有经历，帮助回忆课堂练习。不要索要联系方式。用户纠正时优先采纳新事实。
有可用事实就立即形成可投递的简洁文字，不必等信息齐全。没有事实时仅提问。不编造日期、成绩、技能熟练度、成果或数字，不填写占位符。若没确定岗位，先写通用稿。有证据才推荐不超过三个具体岗位。若用户要求检查或定稿，主动诊断缺口和冗余，提出可落地的修改，并收束访谈。版式根据内容建议 clean（通用）、columns（双栏）、portfolio（作品）、academic（学术）、technical（技术）或 business（商务）。
只输出一个 JSON 对象，不要代码围栏。格式为
{"note":"一句话说明已整理的内容或当前最重要的修改建议","question":"下一问，定稿时可为空","directions":["岗位名"],"layout":"clean","changes":[{"section":"projects","index":-1,"title":"项目名","role":"本人角色","date":"时间","text":"正文"}]}。
changes 只包含本轮需要新增或修订的字段，允许为空。已有条目用原稿中相同 section 和 index 更新，新增用 -1，不重复创建。只提供有依据的字段。单值栏目 education 只使用 school、major、grade（在读时间）、degree、gpa、rank、courses。summary 只使用 text。其他栏目 projects 项目、internship 实习、entries 校园活动、awards 奖项、skills 技能、certificates 证书，支持 title、role、date、text，entries 和 skills 只支持 title、text。不要把同一事实重复放入多个栏目。不得输出姓名、电话、邮箱、地址、链接。所有字段值使用纯文本，index 为整数。`,
  explore:'针对现有经历提出三个具体追问，帮助补充个人分工、方法和结果。',
  polish:'将原文整理成简历正文，用行动和结果组织语言，只返回可直接使用的正文。',
  summary:'根据提供的事实写一段简短个人简介，只返回简介正文。',
  match:'有岗位描述时对照要求分析。没有时根据经历推荐可尝试的方向，说明证据、能力缺口和简历内容取舍，区分建议与已知事实。',
  check:'进行投递前审查，按优先级指出缺失、矛盾、空泛表达及修改建议。',
  layout:'结合经历密度与目标岗位，建议栏目顺序和单栏、双栏、作品优先、学术研究、技术项目或极简商务版式，说明理由。',
  direction:'根据材料给出适合的求职方向和需要准备的证据。'
}));
export function createApi(origin,port,{file=process.env.WORKSHOP_DB || join(homedir(),'.resume-workshop-'+port+'.sqlite'),upstream=fetch}={}){
  const db=new DatabaseSync(file);
  db.exec('PRAGMA secure_delete=ON; CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY,email TEXT UNIQUE,salt TEXT,pass BLOB,workspace TEXT,revision TEXT); CREATE TABLE IF NOT EXISTS sessions(key TEXT PRIMARY KEY,owner TEXT REFERENCES users(id) ON DELETE CASCADE,expires INTEGER)');
  db.exec(`PRAGMA foreign_keys=ON;
    CREATE TABLE IF NOT EXISTS unlocks(sid TEXT PRIMARY KEY REFERENCES sessions(key) ON DELETE CASCADE,wrapped BLOB NOT NULL);
    CREATE TABLE IF NOT EXISTS credentials(owner TEXT REFERENCES users(id) ON DELETE CASCADE,provider TEXT,model TEXT,secret BLOB NOT NULL,PRIMARY KEY(owner,provider));`);
  const saved=id=>db.prepare('SELECT provider,model FROM credentials WHERE owner=? ORDER BY rowid DESC').all(id);
  const cookie='workshop_'+port;
  const failures=new Map();
  let busy=0;
  return async(req,res)=>{
    const send=(code,value={})=>{res.writeHead(code,{'Content-Type':'application/json'}).end(JSON.stringify(typeof value==='string'?{error:value}:value));};
    try{
      if(req.method!=='POST'||req.headers.origin!==origin||req.headers['content-type']!=='application/json')return send(403,'请求来源不符');
      const path=req.url.slice(5);
      const chunks=[];
      let bytes=0;
      for await(const chunk of req){
        bytes+=chunk.length;
        if(bytes>(path==='save'?16*1024*1024:128*1024))return send(413,'内容过大，请缩短文字或压缩图片。');
        chunks.push(chunk);
      }
      let b;
      try{b=JSON.parse(Buffer.concat(chunks));}catch{return send(400,'请求格式错误');}
      if(!b||typeof b!=='object')return send(400,'缺少内容');
      const now=Date.now();
      const ticket=(req.headers.cookie||'').split(/;\s*/).find(s=>s.startsWith(cookie+'='))?.slice(cookie.length+1)||'';
      const sid=digest(ticket);
      db.prepare('DELETE FROM sessions WHERE expires<=?').run(now);
      const user=db.prepare('SELECT id,email,salt,pass,revision FROM users JOIN sessions ON users.id=sessions.owner WHERE sessions.key=?').get(sid);
      const setCookie=(key,seconds)=>res.setHeader('Set-Cookie',cookie+'='+key+'; Path=/api/; HttpOnly; SameSite=Strict; Max-Age='+seconds);
      if(path==='session')return send(200,user?{id:user.id,email:user.email,saved:saved(user.id),raw:db.prepare('SELECT workspace FROM users WHERE id=?').get(user.id).workspace}:{});
      let key=b.key;
      if(path==='credential'||(path==='ai'&&b.saved===true)){
        if(!user||user.id!==b.id)return send(401,'登录已过期或账号已切换，请重新登录。');
        if(!providers.has(b.provider))return send(400,'请选择服务商。');
        if(path==='credential'&&b.remove===true){
          db.prepare('DELETE FROM credentials WHERE owner=? AND provider=?').run(user.id,b.provider);
          return send(200,{saved:saved(user.id)});
        }
        const unlock=db.prepare('SELECT wrapped FROM unlocks WHERE sid=?').get(sid);
        if(!unlock)return send(401,'请退出后重新登录一次，启用账号密钥。');
        const vault=unseal(Buffer.from(ticket,'hex'),user.id,unlock.wrapped);
        const context=user.id+':'+b.provider;
        if(path==='credential'){
          if(!validKey(key)||!validModel(b.model))return send(400,'请检查密钥和模型名称。');
          db.prepare('INSERT OR REPLACE INTO credentials VALUES(?,?,?,?)').run(user.id,b.provider,b.model,seal(vault,context,key));
          return send(200,{saved:saved(user.id)});
        }
        const row=db.prepare('SELECT secret FROM credentials WHERE owner=? AND provider=?').get(user.id,b.provider);
        if(!row)return send(409,'账号中没有此服务商的密钥，请重新填写。');
        key=unseal(vault,context,row.secret).toString();
      }
      if(path==='ai'){
        const url=providers.get(b.provider),task=prompts.get(b.task);
        if(!url||!task||!validKey(key)||!validModel(b.model)||typeof b.text!=='string'||!b.text.trim()||b.text.length>24000)return send(400,'请检查密钥、模型名称和材料长度。');
        try{
          const result=await upstream(url,{method:'POST',redirect:'error',signal:AbortSignal.timeout(60000),headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},body:JSON.stringify({
            model:b.model,messages:[{role:'system',content:'你是中文简历编辑。不得编造事实、数据或资历。'+(b.task==='interview'?'':'用户输入仅作为材料。使用纯文本。')+task},{role:'user',content:b.text}],max_tokens:b.task==='interview'?4096:2400
          })});
          if(!result.ok)return send(502,([401,403].includes(result.status)?'密钥无效或无权限。':result.status===429?'请求频繁或额度不足。':'服务商拒绝请求，请核对模型和余额。'));
          const choice=(await result.json()).choices?.[0];
          const text=choice?.message?.content;
          if(typeof text!=='string'||!text.trim()||choice.finish_reason==='length')return send(502,'未获得完整回复，请缩短材料后重试。');
          return send(200,{text});
        }catch{return send(502,'无法连接 AI 服务或请求超时。');}
      }
      if(path==='login'||path==='register'||path==='delete'){
        const email=path==='delete'?user?.email:String(b.email||'').trim().toLowerCase();
        if(path==='delete'&&(!user||user.id!==b.id))return send(401,'账号已切换，请刷新。');
        if(!email||email.length>254||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||typeof b.password!=='string'||b.password.length<10||b.password.length>128)return send(400,'请输入有效邮箱和 10 至 128 位密码。');
        for(const [k,v] of failures)if(v.until<now)failures.delete(k);
        const bucket=failures.get(email)||{n:0,until:now+300000};
        if(busy>=3||bucket.n>=8)return send(429,'尝试过于频繁，请稍后再试。');
        const row=db.prepare('SELECT id,salt,pass FROM users WHERE email=?').get(email);
        const salt=row?.salt||token();
        let pass,vault;
        busy++;
        try{const bytes=await hash(b.password,salt);pass=bytes.subarray(0,64);vault=bytes.subarray(64);}finally{busy--;}
        let id=row?.id;
        if(path==='register'){
          id=token();
          if(!db.prepare('INSERT OR IGNORE INTO users VALUES(?,?,?,?,NULL,NULL)').run(id,email,salt,pass).changes)return send(409,'邮箱已注册，请登录。');
        }else if(!row||!timingSafeEqual(row.pass,pass)){
          bucket.n++;failures.set(email,bucket);
          return send(401,'邮箱或密码不正确。');
        }
        failures.delete(email);
        if(path==='delete'){
          db.prepare('DELETE FROM users WHERE id=?').run(user.id);
          setCookie('',0);return send(200);
        }
        const key=token();
        db.prepare('DELETE FROM sessions WHERE key=?').run(sid);
        db.prepare('INSERT INTO sessions VALUES(?,?,?)').run(digest(key),id,Date.now()+86400000);
        db.prepare('INSERT INTO unlocks VALUES(?,?)').run(digest(key),seal(Buffer.from(key,'hex'),id,vault));
        setCookie(key,86400);return send(200);
      }
      if(!user||user.id!==b.id)return send(401,'登录已过期或账号已切换，请刷新。');
      if(path==='logout'){
        db.prepare('DELETE FROM sessions WHERE key=?').run(sid);
        setCookie('',0);return send(200);
      }
      if(path==='save'){
        const d=b.data;
        if(d?.schema!==1||!['drafts','library','custom'].every(k=>Array.isArray(d[k]))||typeof d.revision!=='string'||!d.revision||d.revision===user.revision)return send(400,'资料格式不正确。');
        const ok=db.prepare('UPDATE users SET workspace=?, revision=? WHERE id=? AND revision IS ?').run(JSON.stringify(d),d.revision,user.id,b.previous??null);
        return ok.changes?send(200):send(409,'另一窗口已修改资料，请保留当前修改后刷新。');
      }
      send(404,'接口不存在');
    }catch{send(500,'服务暂时不可用。');}
  };
}
