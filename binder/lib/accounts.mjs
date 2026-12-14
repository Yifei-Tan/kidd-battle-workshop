import {DatabaseSync,backup} from 'node:sqlite';
import {randomBytes,randomUUID,scrypt as deriveKey,timingSafeEqual,createHash} from 'node:crypto';
import {promisify} from 'node:util';
import {mkdirSync,existsSync,copyFileSync,rmSync,chmodSync} from 'node:fs';
import path from 'node:path';
import {fail} from './domain.mjs';

const scrypt=promisify(deriveKey);
const digest=value=>createHash('sha256').update(value).digest('hex');
const sessionLifetime=14*24*60*60*1000;
const cookieName='ptcg_session';

export function openAccounts(dataDir){
  mkdirSync(dataDir,{recursive:true});
  const db=new DatabaseSync(path.join(dataDir,'accounts.sqlite'));
  db.exec(`PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;
    CREATE TABLE IF NOT EXISTS users(
      id TEXT PRIMARY KEY, username TEXT NOT NULL UNIQUE COLLATE NOCASE,
      salt TEXT NOT NULL, password_hash TEXT NOT NULL, created_at TEXT NOT NULL,
      ready INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE IF NOT EXISTS sessions(
      session_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id),
      csrf_token TEXT NOT NULL, expires_at INTEGER NOT NULL);`);
  const directory=user=>path.join(dataDir,'accounts',user.id);
  const publicUser=user=>({id:user.id,username:user.username});
  const attempts=new Map();
  const dummySalt=randomBytes(16).toString('hex');

  function credentials(username,password){
    if(typeof username!=='string'||!/^[A-Za-z0-9_]{3,32}$/.test(username))fail('用户名需为3–32位字母、数字或下划线');
    if(typeof password!=='string'||password.length<6||password.length>128)fail('密码需为6–128个字符');
  }
  async function create(username,password,{importLegacy=false}={}){
    credentials(username,password);
    if(db.prepare('SELECT id FROM users WHERE username=?').get(username))fail('用户名已存在',409);
    const salt=randomBytes(16).toString('hex');
    const hash=Buffer.from(await scrypt(password,salt,64)).toString('hex');
    const user={id:randomUUID(),username};
    try{
      db.prepare('INSERT INTO users VALUES(?,?,?,?,?,0)').run(user.id,username,salt,hash,new Date().toISOString());
    }catch(error){
      if(db.prepare('SELECT id FROM users WHERE username=?').get(username))fail('用户名已存在',409);
      throw error;
    }
    const target=directory(user);
    try{
      mkdirSync(target,{recursive:true,mode:0o700});
      const legacy=path.join(dataDir,'ptcg.sqlite');
      if(importLegacy&&existsSync(legacy)){
        const archive=path.join(dataDir,'migration-backups',Date.now()+'-'+user.id);
        mkdirSync(archive,{recursive:true,mode:0o700});
        const source=new DatabaseSync(legacy,{readOnly:true});
        try{await backup(source,path.join(archive,'ptcg.sqlite'));}finally{source.close();}
        copyFileSync(path.join(archive,'ptcg.sqlite'),path.join(target,'ptcg.sqlite'));
        for(const name of ['ai-deck-latest.json']){
          if(existsSync(path.join(dataDir,name))){
            copyFileSync(path.join(dataDir,name),path.join(archive,name));
            copyFileSync(path.join(dataDir,name),path.join(target,name));
          }
        }
      }
      db.prepare('UPDATE users SET ready=1 WHERE id=?').run(user.id);
      return publicUser(user);
    }catch(error){
      db.prepare('DELETE FROM users WHERE id=?').run(user.id);
      rmSync(target,{recursive:true,force:true});
      throw error;
    }
  }
  function issue(user,res){
    const raw=randomBytes(32).toString('hex'),csrf=randomBytes(32).toString('hex');
    db.prepare('DELETE FROM sessions WHERE expires_at<?').run(Date.now());
    db.prepare('INSERT INTO sessions VALUES(?,?,?,?)').run(digest(raw),user.id,csrf,Date.now()+sessionLifetime);
    res.setHeader('set-cookie',`${cookieName}=${raw}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${sessionLifetime/1000}`);
    return {user:publicUser(user),token:csrf};
  }
  function passwordAttempt(username,remoteAddress){
    const key=remoteAddress+'|'+username.toLowerCase();
    let record=attempts.get(key);
    if(record&&record.until>Date.now()&&record.failures>=10)fail('密码验证失败次数过多，请15分钟后重试',429);
    if(!record||record.until<=Date.now()){
      record={failures:0,until:Date.now()+15*60000};
      if(attempts.size>=1000)attempts.delete(attempts.keys().next().value);
      attempts.set(key,record);
    }
    return {key,record};
  }
  async function login(username,password,remoteAddress,res){
    if(typeof username!=='string'||username.length>128||typeof password!=='string'||password.length>128)fail('用户名或密码错误',401);
    const {key,record}=passwordAttempt(username,remoteAddress);
    const user=db.prepare('SELECT * FROM users WHERE username=? AND ready=1').get(username);
    const hash=Buffer.from(await scrypt(password,user?.salt||dummySalt,64));
    const latest=user&&db.prepare('SELECT password_hash FROM users WHERE id=? AND ready=1').get(user.id);
    if(!user||latest?.password_hash!==user.password_hash||!timingSafeEqual(hash,Buffer.from(user.password_hash,'hex'))){
      record.failures++;
      fail('用户名或密码错误',401);
    }
    attempts.delete(key);
    return issue(user,res);
  }
  function session(req){
    const raw=(req.headers.cookie||'').split(';').map(part=>part.trim()).find(part=>part.startsWith(cookieName+'='))?.slice(cookieName.length+1);
    if(!/^[a-f0-9]{64}$/.test(raw||''))return null;
    const row=db.prepare(`SELECT s.session_hash,s.csrf_token,s.expires_at,u.id,u.username
      FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.session_hash=? AND u.ready=1`).get(digest(raw));
    if(!row||row.expires_at<=Date.now())return null;
    return {user:publicUser(row),token:row.csrf_token,hash:row.session_hash};
  }
  function logout(current,res){
    db.prepare('DELETE FROM sessions WHERE session_hash=?').run(current.hash);
    res.setHeader('set-cookie',`${cookieName}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0`);
  }
  async function changePassword(current,currentPassword,newPassword,remoteAddress,res){
    credentials(current.user.username,newPassword);
    if(typeof currentPassword!=='string'||currentPassword.length>128)fail('请输入正确的当前密码');
    const {key,record}=passwordAttempt(current.user.username,remoteAddress);
    const user=db.prepare('SELECT * FROM users WHERE id=? AND ready=1').get(current.user.id);
    if(!user)fail('请重新登录',401);
    const previousHash=Buffer.from(await scrypt(currentPassword,user.salt,64));
    if(!timingSafeEqual(previousHash,Buffer.from(user.password_hash,'hex'))){
      record.failures++;
      fail('当前密码不正确');
    }
    const salt=randomBytes(16).toString('hex');
    const hash=Buffer.from(await scrypt(newPassword,salt,64)).toString('hex');
    db.exec('BEGIN IMMEDIATE');
    try{
      const active=db.prepare('SELECT user_id FROM sessions WHERE session_hash=? AND expires_at>?').get(current.hash,Date.now());
      if(active?.user_id!==user.id)fail('登录已失效，请重新登录',401);
      const updated=db.prepare('UPDATE users SET salt=?,password_hash=? WHERE id=? AND password_hash=?').run(salt,hash,user.id,user.password_hash);
      if(Number(updated.changes)!==1)fail('密码已在其他窗口修改，请重新登录',401);
      db.prepare('DELETE FROM sessions WHERE user_id=?').run(user.id);
      db.exec('COMMIT');
    }catch(error){db.exec('ROLLBACK');throw error;}
    attempts.delete(key);
    res.setHeader('set-cookie',`${cookieName}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0`);
  }
  chmodSync(path.join(dataDir,'accounts.sqlite'),0o600);
  return {create,login,session,logout,changePassword,directory,close:()=>db.close()};
}
