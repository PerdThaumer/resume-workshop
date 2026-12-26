import {randomUUID} from 'node:crypto';

// Files are kept outside workspace snapshots. A temporary source is linked only
// once the corresponding workspace revision has been saved successfully.
export function sourceStore(db,seal,unseal){
  db.exec(`CREATE TABLE IF NOT EXISTS sources(
    id TEXT PRIMARY KEY, owner TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    value BLOB NOT NULL, expires INTEGER);
    CREATE INDEX IF NOT EXISTS sources_owner ON sources(owner)`);
  return {
    put(owner,key,data){
      db.prepare('DELETE FROM sources WHERE expires<=?').run(Date.now());
      const id=randomUUID();
      db.prepare('INSERT INTO sources VALUES(?,?,?,?)').run(id,owner,seal(key,owner+':'+id,data),Date.now()+86400000);
      return id;
    },
    get(owner,key,id){
      const row=db.prepare('SELECT value FROM sources WHERE owner=? AND id=?').get(owner,id);
      return row?unseal(key,owner+':'+id,row.value):null;
    },
    sync(owner,jobs){
      const keep=new Set(jobs.flatMap(j=>j.files.map(f=>f.source)));
      for(const {id,expires} of db.prepare('SELECT id,expires FROM sources WHERE owner=?').all(owner)){
        if(keep.has(id)&&expires)db.prepare('UPDATE sources SET expires=NULL WHERE id=?').run(id);
        if(!keep.has(id)&&!expires)db.prepare('DELETE FROM sources WHERE id=?').run(id);
      }
    }
  };
}
