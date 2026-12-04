'use strict';
require('dotenv').config();
const express = require('express');
const session = require('express-session');
const PgSession = require('connect-pg-simple')(session);
const { Pool } = require('pg');
const bcrypt = require('bcryptjs');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const path = require('path');
const crypto = require('crypto');

const production = process.env.NODE_ENV === 'production';
if (!process.env.DATABASE_URL || !process.env.SESSION_SECRET || process.env.SESSION_SECRET.length < 32 || !process.env.ADMIN_PASSWORD || process.env.ADMIN_PASSWORD.length < 12) {
  console.error('DATABASE_URL, SESSION_SECRET (32+ chars), ADMIN_PASSWORD (12+ chars) are required.'); process.exit(1);
}
// Neon requires TLS. For other PostgreSQL hosts, use their documented TLS settings.
const pool = new Pool({connectionString:process.env.DATABASE_URL,ssl:production?{rejectUnauthorized:true}:undefined,max:5,connectionTimeoutMillis:15000});
const query=(sql,params=[])=>pool.query(sql,params);
const app = express();
if (process.env.TRUST_PROXY === '1') app.set('trust proxy', 1);
app.disable('x-powered-by');
app.use(helmet({contentSecurityPolicy:{directives:{defaultSrc:["'self'"],scriptSrc:["'self'"],styleSrc:["'self'"],imgSrc:["'self'","data:"],connectSrc:["'self'"],objectSrc:["'none'"],baseUri:["'none'"],frameAncestors:["'none'"]}}}));
app.use(express.json({limit:'40kb'}));
app.use(session({store:new PgSession({pool,tableName:'user_sessions',createTableIfMissing:true,pruneSessionInterval:60*15}),name:'dg.sid',secret:process.env.SESSION_SECRET,resave:false,saveUninitialized:false,rolling:true,cookie:{httpOnly:true,secure:production,sameSite:'lax',maxAge:1000*60*60*12}}));
app.use('/api',(req,res,next)=>{
 if(['POST','PUT','PATCH','DELETE'].includes(req.method)){
  const origin=req.get('origin'),host=req.get('host');
  if(origin){try{if(new URL(origin).host!==host)return res.status(403).json({error:'허용되지 않은 요청입니다.'});}catch{return res.status(403).json({error:'허용되지 않은 요청입니다.'});}}
  else if(req.get('sec-fetch-site')==='cross-site')return res.status(403).json({error:'허용되지 않은 요청입니다.'});
 } next();
});
const authLimiter=rateLimit({windowMs:15*60*1000,limit:12,standardHeaders:'draft-7',legacyHeaders:false,message:{error:'로그인 시도가 너무 많습니다. 15분 후 다시 시도하세요.'}});
const writeLimiter=rateLimit({windowMs:60*1000,limit:40,standardHeaders:'draft-7',legacyHeaders:false,message:{error:'요청이 너무 많습니다.'}});
app.use('/api',writeLimiter);
const asyncRoute=fn=>(req,res,next)=>Promise.resolve(fn(req,res,next)).catch(next);
const fail=(res,msg,status=400)=>res.status(status).json({error:msg});
const requireMember=(req,res,next)=>req.session.memberId?next():fail(res,'로그인이 필요합니다.',401);
const requireAdmin=(req,res,next)=>req.session.isAdmin?next():fail(res,'관리자 권한이 필요합니다.',403);
const memberView=m=>({id:m.id,nickname:m.nickname,specs:m.specs_json||{},updatedAt:m.updated_at});
const cleanNickname=v=>typeof v==='string'?v.trim():'';
const getMember=async id=>(await query('SELECT * FROM members WHERE id=$1',[id])).rows[0];
function validateSpecs(body){
 const source=body&&body.specs;
 if(!source||typeof source!=='object'||Array.isArray(source))throw Error('스펙 형식이 올바르지 않습니다.');
 const count=(v,name)=>{if(!Number.isSafeInteger(v)||v<0||v>1000000)throw Error(name+'은(는) 0 이상 100만 이하의 정수여야 합니다.');return v;};
 const pendant=count(source.pendant,'태양의 펜던트');
 const gems={};for(const key of ['체','공','방']){gems[key]={};for(const level of ['36','38','40','42','44'])gems[key][level]=count(source.gems?.[key]?.[level],key+' '+level+' 젬');}
 const materials={};for(const key of ['high','single','extreme','full'])materials[key]=count(source.materials?.[key],key+' 재료');
 const allowedAttributes=new Set(['땅','물','불','바람','빛','어둠','악몽','황혼','여명']);
 const allowedTypes=new Set(['체력형','공격형','방어형','체공형','체방형','공방형']);
 const entries=source.dragon90?.entries;
 if(!Array.isArray(entries)||entries.length>54)throw Error('9.0 드래곤 분류는 54개 이하로 입력하세요.');
 const combos=new Set();const dragon90={entries:entries.map(row=>{const attribute=row?.attribute,type=row?.type;if(!allowedAttributes.has(attribute)||!allowedTypes.has(type))throw Error('9.0 드래곤 속성 또는 유형이 올바르지 않습니다.');const combo=attribute+'|'+type;if(combos.has(combo))throw Error('같은 드래곤 조합이 중복되었습니다.');combos.add(combo);return {attribute,type,count:count(row.count,'9.0 드래곤 보유 수')};})};
 if(typeof source.jormungandr!=='boolean')throw Error('요르문간드 클리어 여부를 선택하세요.');
 return {pendant,gems,materials,dragon90,jormungandr:source.jormungandr};
}
async function updateSpecs(id,body){const specs=validateSpecs(body);const r=await query('UPDATE members SET specs_json=$1::jsonb,updated_at=NOW() WHERE id=$2 RETURNING *',[JSON.stringify(specs),id]);return r.rows[0]?memberView(r.rows[0]):null;}
const establishSession=(req,res,fields,payload)=>req.session.regenerate(err=>{if(err)return fail(res,'세션 오류가 발생했습니다.',500);Object.assign(req.session,fields);req.session.save(err=>err?fail(res,'세션 오류가 발생했습니다.',500):res.json(payload));});
app.get('/api/me',asyncRoute(async(req,res)=>{
 if(req.session.isAdmin)return res.json({role:'admin'});
 if(req.session.memberId){const m=await getMember(req.session.memberId);if(m)return res.json({role:'member',member:memberView(m)});}
 res.json({role:'guest'});
}));
app.post('/api/register',authLimiter,asyncRoute(async(req,res)=>{
 const nickname=cleanNickname(req.body.nickname),password=req.body.password;
 if(nickname.length<2||nickname.length>30||/[\x00-\x1f\x7f]/.test(nickname))return fail(res,'닉네임은 2~30자로 입력하세요.');
 if(typeof password!=='string'||password.length<10||Buffer.byteLength(password,'utf8')>72)return fail(res,'비밀번호는 10자 이상, 72바이트 이하로 입력하세요.');
 const hash=await bcrypt.hash(password,12);let m;
 try{m=(await query('INSERT INTO members (nickname,password_hash) VALUES ($1,$2) RETURNING *',[nickname,hash])).rows[0];}
 catch(e){if(e.code==='23505')return fail(res,'이미 사용 중인 닉네임입니다.',409);throw e;}
 establishSession(req,res,{memberId:m.id},{role:'member',member:memberView(m)});
}));
app.post('/api/login',authLimiter,asyncRoute(async(req,res)=>{
 const nickname=cleanNickname(req.body.nickname),password=req.body.password;
 if(typeof password!=='string'||Buffer.byteLength(password,'utf8')>1024)return fail(res,'로그인 정보를 확인하세요.',401);
 const m=(await query('SELECT * FROM members WHERE lower(nickname)=lower($1)',[nickname])).rows[0];
 if(!m||!(await bcrypt.compare(password,m.password_hash)))return fail(res,'닉네임 또는 비밀번호가 올바르지 않습니다.',401);
 establishSession(req,res,{memberId:m.id},{role:'member',member:memberView(m)});
}));
app.post('/api/admin/login',authLimiter,asyncRoute(async(req,res)=>{
 const supplied=req.body.password;
 if(typeof supplied!=='string'||Buffer.byteLength(supplied,'utf8')>1024)return fail(res,'관리자 비밀번호가 올바르지 않습니다.',401);
 const a=crypto.createHash('sha256').update(supplied).digest(),b=crypto.createHash('sha256').update(process.env.ADMIN_PASSWORD).digest();
 if(!crypto.timingSafeEqual(a,b))return fail(res,'관리자 비밀번호가 올바르지 않습니다.',401);
 establishSession(req,res,{isAdmin:true},{role:'admin'});
}));
app.post('/api/logout',(req,res)=>req.session.destroy(()=>{res.clearCookie('dg.sid');res.json({ok:true});}));
app.put('/api/me/specs',requireMember,asyncRoute(async(req,res)=>{try{const m=await updateSpecs(req.session.memberId,req.body);if(!m)return fail(res,'계정을 찾을 수 없습니다.',404);res.json({member:m});}catch(e){if(e.message && e.message!=='')return fail(res,e.message);throw e;}}));
app.get('/api/admin/members',requireAdmin,asyncRoute(async(req,res)=>res.json({members:(await query('SELECT * FROM members ORDER BY updated_at DESC')).rows.map(memberView)})));
app.put('/api/admin/members/:id',requireAdmin,asyncRoute(async(req,res)=>{const id=Number(req.params.id);if(!Number.isSafeInteger(id)||id<1)return fail(res,'잘못된 요청입니다.');try{const m=await updateSpecs(id,req.body);if(!m)return fail(res,'길드원을 찾을 수 없습니다.',404);res.json({member:m});}catch(e){if(e.message && e.message!=='')return fail(res,e.message);throw e;}}));
app.delete('/api/admin/members/:id',requireAdmin,asyncRoute(async(req,res)=>{const id=Number(req.params.id);if(!Number.isSafeInteger(id)||id<1)return fail(res,'잘못된 요청입니다.');const r=await query('DELETE FROM members WHERE id=$1 RETURNING id',[id]);if(!r.rowCount)return fail(res,'길드원을 찾을 수 없습니다.',404);res.json({ok:true});}));
app.use(express.static(path.join(__dirname,'public')));
app.get('*',(req,res)=>res.sendFile(path.join(__dirname,'public','index.html')));
app.use((err,req,res,next)=>{console.error(err);res.status(500).json({error:'서버 오류가 발생했습니다.'});});
async function main(){await query(`CREATE TABLE IF NOT EXISTS members (
 id BIGSERIAL PRIMARY KEY,
 nickname TEXT NOT NULL,
 password_hash TEXT NOT NULL,
 total_power BIGINT NOT NULL DEFAULT 0,
 main_dragon TEXT NOT NULL DEFAULT '',
 dragons_json JSONB NOT NULL DEFAULT '[]'::jsonb,
 owned_dragons_json JSONB NOT NULL DEFAULT '[]'::jsonb,
 created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
 updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
 )`);
 await query("ALTER TABLE members ADD COLUMN IF NOT EXISTS specs_json JSONB NOT NULL DEFAULT '{}'::jsonb");
 await query('CREATE UNIQUE INDEX IF NOT EXISTS members_nickname_lower_idx ON members (lower(nickname))');
 const port=Number(process.env.PORT)||3000;
 app.listen(port,()=>console.log('Dragon Guild listening on port '+port));
}
main().catch(e=>{console.error('Database startup failed:',e);process.exit(1);});
