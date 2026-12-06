'use strict';

const crypto = require('crypto');
const config = require('../config');
const { redisCommand } = require('./redis-rest');

const SESSION_COOKIE = 'calendaria_session';
const OAUTH_COOKIE = 'calendaria_oauth';
const GOOGLE_GRANT_COOKIE = 'calendaria_google_grant';
const SESSION_MAX_AGE_SECONDS = 30 * 24 * 60 * 60;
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
    if (!name) return cookies;
    try {
      cookies[name] = decodeURIComponent(value);
    } catch {
      cookies[name] = value;
    }
    return cookies;
  }, {});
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
  if (!session || session.expiresAt <= Date.now() || !session.user?.sub || !session.csrfToken) {
    return null;
  }
  return session;
}

function setSession(res, session) {
  const storedSession = {
    ...session,
    expiresAt: Date.now() + SESSION_MAX_AGE_MS,
  };
  if (config.features.redisSessions) return writeRemoteCookie(res, SESSION_COOKIE, 'session', storedSession, SESSION_MAX_AGE_SECONDS);
  setEncryptedCookie(res, SESSION_COOKIE, storedSession, {
    maxAge: SESSION_MAX_AGE_SECONDS,
  });
  return storedSession;
}

function clearSession(req, res) {
  clearCookie(res, SESSION_COOKIE);
  if (config.features.redisSessions) return removeRemoteCookie(req, SESSION_COOKIE, 'session');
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
  if (config.features.redisSessions) return readRemoteCookie(req, GOOGLE_GRANT_COOKIE, 'grant').then(validateGrant);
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
    expiresAt: Date.now() + GOOGLE_GRANT_MAX_AGE_MS,
  };
  if (config.features.redisSessions) return writeRemoteCookie(res, GOOGLE_GRANT_COOKIE, 'grant', storedGrant, GOOGLE_GRANT_MAX_AGE_SECONDS);
  setEncryptedCookie(res, GOOGLE_GRANT_COOKIE, storedGrant, {
    maxAge: GOOGLE_GRANT_MAX_AGE_SECONDS,
  });
  return storedGrant;
}

function clearGoogleGrant(res, req) {
  clearCookie(res, GOOGLE_GRANT_COOKIE);
  if (config.features.redisSessions && req) return removeRemoteCookie(req, GOOGLE_GRANT_COOKIE, 'grant');
}

// Redis holds encrypted credentials; the browser only receives an encrypted opaque ID.
function remoteKey(kind,id){ return 'calendaria:v1:'+kind+':'+id; }
function validRemoteId(id){return typeof id==='string' && /^[a-f0-9]{64}$/.test(id);}
async function readRemoteCookie(req,name,kind){
  const ref=readEncryptedCookie(req,name);
  if(!validRemoteId(ref?.id)||ref.kind!==kind)return null;
  const raw=await redisCommand(['GET',remoteKey(kind,ref.id)]);
  const value=decrypt(raw);
  return value?{...value,_redisId:ref.id}:null;
}
async function writeRemoteCookie(res,name,kind,value,ttl){
  const existing=validRemoteId(value._redisId);
  const id=existing?value._redisId:crypto.randomBytes(32).toString('hex');
  const payload={...value};delete payload._redisId;
  const command=['SET',remoteKey(kind,id),encrypt(payload),'EX',String(ttl),...(existing?['XX']:[])];
  if(await redisCommand(command)!=='OK')throw Object.assign(new Error('La sesión dejó de estar disponible. Conecta Google de nuevo.'),{statusCode:401,code:'AUTH_REQUIRED'});
  setEncryptedCookie(res,name,{id,kind},{maxAge:ttl});
  return {...payload,_redisId:id};
}
async function removeRemoteCookie(req,name,kind){
  const ref=readEncryptedCookie(req,name);
  if(validRemoteId(ref?.id)&&ref.kind===kind)await redisCommand(['DEL',remoteKey(kind,ref.id)]);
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
