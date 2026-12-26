import {randomUUID} from 'node:crypto';
import {parseFile,validateUploadFiles} from './importer.mjs';

// Each file has its own checkpoint. Only one parser runs at a time, including OCR.
export function importQueue(db,seal,unseal,sources){
  db.exec(`CREATE TABLE IF NOT EXISTS import_queue(
    id TEXT PRIMARY KEY, owner TEXT NOT NULL, created INTEGER NOT NULL,
    keep INTEGER NOT NULL, title BLOB NOT NULL);
    CREATE TABLE IF NOT EXISTS import_parts(
    job TEXT REFERENCES import_queue(id) ON DELETE CASCADE, n INTEGER,
    state TEXT NOT NULL, payload BLOB, result BLOB, PRIMARY KEY(job,n));
    CREATE INDEX IF NOT EXISTS import_owner ON import_queue(owner);
    CREATE TABLE IF NOT EXISTS import_summaries(owner TEXT,job TEXT,created INTEGER,state TEXT,result BLOB,PRIMARY KEY(owner,job));`);
  const active=new Set(),summarizing=new Set();
  let tail=Promise.resolve();
  const run=(sql,...args)=>db.prepare(sql).run(...args);
  const read=(sql,...args)=>db.prepare(sql).all(...args);
  function schedule(owner,key,id,keep){
    if(active.has(id))return;
    active.add(id);
    tail=tail.then(async()=>{
      for(;;){
        const part=db.prepare("SELECT * FROM import_parts WHERE job=? AND state='queued' ORDER BY n LIMIT 1").get(id);
        if(!part)break;
        const tag=owner+':'+id+':'+part.n;
        const f=JSON.parse(unseal(key,tag,part.payload));
        let result,ok=false;
        try{
          result=await parseFile(f);
          if(!db.prepare('SELECT 1 FROM import_queue WHERE id=?').get(id))break;
          result.name=f.name;
          if(keep)result.source=sources.put(owner,key,Buffer.from(f.data,'base64'));
          ok=true;
        }catch(e){result={name:f.name,error:String(e.message).slice(0,140)};}
        run('UPDATE import_parts SET state=?,payload=?,result=? WHERE job=? AND n=?',
          ok?'done':'failed',ok?null:part.payload,seal(key,tag+':result',JSON.stringify(result)),id,part.n);
      }
    }).catch(()=>console.error('材料解析中断，请重新连接任务。')).finally(()=>active.delete(id));
  }
  return function jobs(owner,key,b,summarize){
    run('DELETE FROM import_queue WHERE created<?',Date.now()-86400000);
    run('DELETE FROM import_summaries WHERE created<?',Date.now()-86400000);
    const stateOf=r=>r.state==='running'&&!summarizing.has(owner+':summary:'+r.job)?'failed':r.state;
    if(summarize||['candidate','forget'].includes(b.op)){
      if(typeof b.job!=='string'||!b.job||b.job.length>100)throw Error('任务编号无效。');
      const tag=owner+':summary:'+b.job;
      if(b.op==='forget'){
        run('DELETE FROM import_summaries WHERE owner=? AND job=?',owner,b.job);
        return {};
      }
      if(summarize){
        if(summarizing.has(tag)||summarizing.size>=6)throw Error('汇总任务正在处理，请稍后再试。');
        run("INSERT OR REPLACE INTO import_summaries VALUES(?,?,?,'running',NULL)",owner,b.job,Date.now());
        summarizing.add(tag);
        Promise.resolve().then(summarize).then(({candidate})=>{
          run("UPDATE import_summaries SET state='done',result=? WHERE owner=? AND job=?",
            seal(key,tag,JSON.stringify(candidate)),owner,b.job);
        }).catch(()=>run("UPDATE import_summaries SET state='failed' WHERE owner=? AND job=?",owner,b.job))
          .finally(()=>summarizing.delete(tag));
        return {state:'running'};
      }
      const row=db.prepare('SELECT job,state,result FROM import_summaries WHERE owner=? AND job=?').get(owner,b.job);
      if(!row)throw Error('汇总任务已移除或过期。');
      return {state:stateOf(row),candidate:row.result?JSON.parse(unseal(key,tag,row.result)):undefined};
    }
    const all=()=>read('SELECT * FROM import_queue WHERE owner=? ORDER BY created DESC',owner);
    const find=()=>all().find(j=>j.id===b.job);
    const decode=(j,part)=>JSON.parse(unseal(key,owner+':'+j.id+':'+part.n+':result',part.result));
    function info(j){
      const parts=read('SELECT n,state FROM import_parts WHERE job=? ORDER BY n',j.id);
      const done=parts.filter(p=>p.state==='done').length;
      const failed=parts.filter(p=>p.state==='failed').length;
      const running=done+failed<parts.length;
      if(running)schedule(owner,key,j.id,j.keep);
      return {id:j.id,at:new Date(j.created).toISOString(),...JSON.parse(unseal(key,owner+':'+j.id,j.title)),
        errors:failed?read("SELECT n,result FROM import_parts WHERE job=? AND state='failed'",j.id).map(p=>{const f=decode(j,p);return f.name+' · '+f.error;}):[],
        total:parts.length,done,failed,state:running?'running':failed?'failed':'done'};
    }
    if(b.op==='list')return {jobs:all().map(info),summaries:read('SELECT job,state FROM import_summaries WHERE owner=?',owner)
      .map(r=>({...r,state:stateOf(r)}))};
    if(b.op==='start'){
      if(all().length>=12||db.prepare('SELECT count(*) n FROM import_queue').get().n>=64)throw Error('待处理批次过多，请先处理或移除旧任务。');
      const files=validateUploadFiles(b.files);
      const id=randomUUID(),title=files[0].path+' 等 '+files.length+' 份';
      db.exec('BEGIN');
      try{
        run('INSERT INTO import_queue VALUES(?,?,?,?,?)',id,owner,Date.now(),Number(!!b.keep),seal(key,owner+':'+id,JSON.stringify({name:title,names:files.map(f=>f.path)})));
        files.forEach((f,n)=>run("INSERT INTO import_parts VALUES(?,?,'queued',?,NULL)",id,n,
          seal(key,owner+':'+id+':'+n,JSON.stringify({name:f.path,data:f.buffer.toString('base64')}))));
        db.exec('COMMIT');
      }catch(e){db.exec('ROLLBACK');throw e;}
      return info(findById(id));
    }
    function findById(id){return all().find(j=>j.id===id);}
    const j=find();
    if(!j)throw Error('任务已移除或已过期。');
    if(b.op==='remove'){run('DELETE FROM import_queue WHERE id=?',j.id);return {};}
    if(b.op==='retry'){
      run("UPDATE import_parts SET state='queued',result=NULL WHERE job=? AND state='failed'",j.id);
    }
    const summary=info(j);
    if(b.op==='read'){
      const parts=read('SELECT n,result FROM import_parts WHERE job=? AND result IS NOT NULL ORDER BY n',j.id);
      return {...summary,files:parts.map(p=>decode(j,p))};
    }
    return summary;
  };
}
