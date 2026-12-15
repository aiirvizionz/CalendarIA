'use strict';

const crypto = require('crypto');
const config = require('../config');
const { redisCommand, unavailable } = require('./redis-rest');

const SESSION_COOKIE = 'calendaria_session';
const OAUTH_COOKIE = 'calendaria_oauth';
const GOOGLE_GRANT_COOKIE = 'calendaria_google_grant';
const SESSION_MAX_AGE_SECONDS = 7 * 24 * 60 * 60;
const SESSION_MAX_AGE_MS = SESSION_MAX_AGE_SECONDS * 1000;
const GOOGLE_GRANT_MAX_AGE_SECONDS = 180 * 24 * 60 * 60;
const GOOGLE_GRANT_MAX_AGE_MS = GOOGLE_GRANT_MAX_AGE_SECONDS * 1000;

function encode(value) {
  return Buffer.from(value).toString('base64url');
}

function decode(value) {
  return Buffer.from(value, 'base64url');
}

function encrypt(payload) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', config.sessionKey, iv);
  const plaintext = Buffer.from(JSON.stringify(payload), 'utf8');
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${encode(iv)}.${encode(tag)}.${encode(ciphertext)}`;
}

function decrypt(token) {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;

  try {
    const [iv, tag, ciphertext] = parts.map(decode);
    const decipher = crypto.createDecipheriv('aes-256-gcm', config.sessionKey, iv);
    decipher.setAuthTag(tag);
    const plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
    return JSON.parse(plaintext.toString('utf8'));
  } catch {
    return null;
  }
}

function parseCookies(header = '') {
  return header.split(';').reduce((cookies, pair) => {
    const separator = pair.indexOf('=');
    if (separator < 0) return cookies;
    const name = pair.slice(0, separator).trim();
    const value = pair.slice(separator + 1).trim();
    if (!name || ['__proto__','constructor','prototype'].includes(name)) return cookies;
    if (Object.hasOwn(cookies,name)) { cookies[name] = null; return cookies; }
    try {
      cookies[name] = decodeURIComponent(value);
    } catch {
      cookies[name] = value;
    }
    return cookies;
  }, Object.create(null));
}

function cookie(name, value, options = {}) {
  const parts = [`${name}=${encodeURIComponent(value)}`];
  parts.push(`Path=${options.path || '/'}`);
  if (options.maxAge != null) parts.push(`Max-Age=${Math.max(0, Math.floor(options.maxAge))}`);
  if (options.httpOnly !== false) parts.push('HttpOnly');
  if (config.isProduction) parts.push('Secure');
  parts.push(`SameSite=${options.sameSite || 'Lax'}`);
  return parts.join('; ');
}

function readEncryptedCookie(req, name) {
  const cookies = parseCookies(req.headers.cookie);
  return decrypt(cookies[name]);
}

function setEncryptedCookie(res, name, payload, options = {}) {
  res.append('Set-Cookie', cookie(name, encrypt(payload), options));
}

function clearCookie(res, name, options = {}) {
  res.append('Set-Cookie', cookie(name, '', { ...options, maxAge: 0 }));
}

function readSession(req) {
  if (config.features.redisSessions) return readRemoteCookie(req, SESSION_COOKIE, 'session').then(validateSession);
  return validateSession(readEncryptedCookie(req, SESSION_COOKIE));
}

function validateSession(session) {
  if (!session || !Number.isFinite(session.issuedAt) || session.issuedAt + SESSION_MAX_AGE_MS <= Date.now() || session.expiresAt <= Date.now() || !session.user?.sub || !session.csrfToken) {
    return null;
  }
  return session;
}

function setSession(res, session) {
  const issuedAt = session.issuedAt ?? Date.now();
  const expiresAt = Math.min(issuedAt + SESSION_MAX_AGE_MS, session.expiresAt ?? Infinity);
  const maxAge = Math.ceil((expiresAt - Date.now()) / 1000);
  if (maxAge <= 0) throw authRequired();
  const storedSession = { ...session, issuedAt, expiresAt };
  if (config.features.redisSessions) return writeRemoteCookie(res, SESSION_COOKIE, 'session', storedSession, maxAge);
  setEncryptedCookie(res, SESSION_COOKIE, storedSession, { maxAge });
  return storedSession;
}

function clearSession(req, res) {
  if (config.features.redisSessions) return removeRemoteCookie(req, SESSION_COOKIE, 'session').then(() => clearCookie(res, SESSION_COOKIE));
  clearCookie(res, SESSION_COOKIE);
}

function setOAuthState(res, payload) {
  setEncryptedCookie(res, OAUTH_COOKIE, payload, {
    path: '/api/auth/google/callback',
    maxAge: 10 * 60,
  });
}

function readOAuthState(req) {
  return readEncryptedCookie(req, OAUTH_COOKIE);
}

function clearOAuthState(res) {
  clearCookie(res, OAUTH_COOKIE, {
    path: '/api/auth/google/callback',
  });
}

function readGoogleGrant(req) {
  if (config.features.redisSessions) {
    const fallback = readEncryptedCookie(req, GOOGLE_GRANT_COOKIE);
    if (fallback?.storage === 'browser-grant' && fallback.kind === 'grant') return validateGrant(fallback);
    return readRemoteCookie(req, GOOGLE_GRANT_COOKIE, 'grant').then(validateGrant);
  }
  return validateGrant(readEncryptedCookie(req, GOOGLE_GRANT_COOKIE));
}
function validateGrant(grant) {
  if (!grant || grant.expiresAt <= Date.now() || !grant.sub || !grant.refreshToken) {
    return null;
  }
  return grant;
}

function setGoogleGrant(res, grant) {
  const storedGrant = {
    sub: grant.sub,
    email: grant.email || '',
    refreshToken: grant.refreshToken,
    ...(grant._redisId ? { _redisId: grant._redisId } : {}),
    ...(grant._localId ? { _localId: grant._localId } : {}),
    expiresAt: Date.now() + GOOGLE_GRANT_MAX_AGE_MS,
  };
  if (config.features.redisSessions) return writeRemoteCookie(res, GOOGLE_GRANT_COOKIE, 'grant', storedGrant, GOOGLE_GRANT_MAX_AGE_SECONDS);
  setEncryptedCookie(res, GOOGLE_GRANT_COOKIE, storedGrant, {
    maxAge: GOOGLE_GRANT_MAX_AGE_SECONDS,
  });
  return storedGrant;
}

function clearGoogleGrant(res, req) {
  if (config.features.redisSessions && req) return removeRemoteCookie(req, GOOGLE_GRANT_COOKIE, 'grant').then(() => clearCookie(res, GOOGLE_GRANT_COOKIE));
  clearCookie(res, GOOGLE_GRANT_COOKIE);
}

// No cached remote credentials are used to authorize requests. Fresh OAuth
// logins can use a separate temporary encrypted and revocable memory store.
const localRecords=new Map();
const LOCAL_TTL_SECONDS=3600, LOCAL_MAX_RECORDS=2000;
function sweepLocal(){
  const now=Date.now();
  for(const [key,record] of localRecords)if(record.expiresAt<=now)localRecords.delete(key);
}
setInterval(sweepLocal,60000).unref();
function remoteKey(kind,id){return 'calendaria:v1:'+kind+':'+id;}
function validRemoteId(id){return typeof id==='string'&&/^[a-f0-9]{64}$/.test(id);}
function authRequired(){return Object.assign(new Error('La sesión dejó de estar disponible. Conecta Google de nuevo.'),{statusCode:401,code:'AUTH_REQUIRED'});}
function payloadOnly(value){const payload={...value};delete payload._redisId;delete payload._localId;return payload;}
function writeLocalCookie(res,name,kind,value,ttl){
  sweepLocal();
  const existing=validRemoteId(value._localId);
  const id=existing?value._localId:crypto.randomBytes(32).toString('hex');
  const key=remoteKey(kind,id),prior=localRecords.get(key);
  if(existing&&!prior)throw authRequired();
  if(!existing&&localRecords.size>=LOCAL_MAX_RECORDS)throw unavailable();
  const expiresAt=Math.min(value.expiresAt,prior?.expiresAt??Date.now()+LOCAL_TTL_SECONDS*1000);
  if(expiresAt<=Date.now())throw authRequired();
  const payload={...payloadOnly(value),expiresAt};
  localRecords.set(key,{encrypted:encrypt(payload),expiresAt});
  setEncryptedCookie(res,name,{id,kind,storage:'local'},{maxAge:Math.min(ttl,Math.ceil((expiresAt-Date.now())/1000))});
  return {...payload,_localId:id};
}
async function readRemoteCookie(req,name,kind){
  const ref=readEncryptedCookie(req,name);
  if(!validRemoteId(ref?.id)||ref.kind!==kind)return null;
  if(ref.storage==='local'){
    const key=remoteKey(kind,ref.id),record=localRecords.get(key);
    if(!record||record.expiresAt<=Date.now()){localRecords.delete(key);return null;}
    const value=decrypt(record.encrypted);
    return value?{...value,_localId:ref.id}:null;
  }
  if(ref.storage!==undefined&&ref.storage!=='redis')return null;
  const raw=await redisCommand(['GET',remoteKey(kind,ref.id)]);
  const value=decrypt(raw);
  return value?{...value,_redisId:ref.id}:null;
}
async function writeRemoteCookie(res,name,kind,value,ttl){
  if(kind !== 'grant' && validRemoteId(value._localId))return writeLocalCookie(res,name,kind,value,ttl);
  const existing=validRemoteId(value._redisId);
  const id=existing?value._redisId:crypto.randomBytes(32).toString('hex');
  const payload=payloadOnly(value);
  const command=['SET',remoteKey(kind,id),encrypt(payload),'EX',String(ttl),...(existing?['XX']:[])];
  let result;
  try{result=await redisCommand(command);}
  catch(error){
    if(error.code!=='REDIS_UNAVAILABLE'||existing)throw error;
    // A freshly verified Google grant can use the existing encrypted-cookie
    // storage model during an outage. It never authenticates a session by itself.
    // Never fall back from an existing remote reference or cache its credentials.
    if(kind==='grant'){
      setEncryptedCookie(res,name,{...payload,kind:'grant',storage:'browser-grant'},{maxAge:ttl});
      return payload;
    }
    return writeLocalCookie(res,name,kind,value,ttl);
  }
  if(result!=='OK')throw authRequired();
  setEncryptedCookie(res,name,{id,kind},{maxAge:ttl});
  return {...payload,_redisId:id};
}
async function removeRemoteCookie(req,name,kind){
  const ref=readEncryptedCookie(req,name);
  if(!validRemoteId(ref?.id)||ref.kind!==kind)return;
  if(ref.storage==='local'){localRecords.delete(remoteKey(kind,ref.id));return;}
  if(ref.storage===undefined||ref.storage==='redis')await redisCommand(['DEL',remoteKey(kind,ref.id)]);
}
function createCsrfToken() {
  return crypto.randomBytes(32).toString('base64url');
}

async function requireSession(req, res, next) {
  try {
    const session = await readSession(req);
    if (!session) return res.status(401).json({ error: { code: 'AUTH_REQUIRED', message: 'Inicia sesión con Google para continuar' } });
    req.session = session;
    return next();
  } catch(error) { return next(error); }
}

function requireCsrf(req, res, next) {
  const received = String(req.get('x-csrf-token') || '');
  const expected = String(req.session?.csrfToken || '');
  const receivedBytes = Buffer.from(received), expectedBytes = Buffer.from(expected);
  const valid = receivedBytes.length === expectedBytes.length
    && receivedBytes.length > 0
    && crypto.timingSafeEqual(receivedBytes, expectedBytes);

  if (!valid) {
    return res.status(403).json({ error: { code: 'CSRF_INVALID', message: 'La solicitud de seguridad expiró. Recarga la página.' } });
  }
  return next();
}

module.exports = {
  clearGoogleGrant,
  clearOAuthState,
  clearSession,
  createCsrfToken,
  readGoogleGrant,
  readOAuthState,
  readSession,
  requireCsrf,
  requireSession,
  setGoogleGrant,
  setOAuthState,
  setSession,
};
