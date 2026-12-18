import assert from 'node:assert/strict';
import axios, { AxiosError, AxiosHeaders } from 'axios';
import { test } from 'node:test';
import {createServer} from 'vite';
process.env.VITE_API_BASE_URL = 'http://127.0.0.1:4174/api/v1';
const server=await createServer({envDir:false,server:{middlewareMode:true,ws:false}});
try {
const {installAuthInterceptor}=await server.ssrLoadModule('/src/shared/api/interceptors/auth-interceptor.ts');
const {installRegistrationInterceptor}=await server.ssrLoadModule('/src/shared/api/interceptors/registration-interceptor.ts');
const {createRefreshCoordinator}=await server.ssrLoadModule('/src/shared/api/session/refresh-coordinator.ts');
const {subscribeToSessionEvents}=await server.ssrLoadModule('/src/shared/api/session/session-events.ts');
const {authClient,runAuthSessionTransition}=await server.ssrLoadModule('/src/shared/api/clients/auth-client.ts');
function deferred(){let resolve,reject;const promise=new Promise((yes,no)=>{resolve=yes;reject=no});return {promise,resolve,reject}}
const ok=(config)=>({config,status:200,statusText:'OK',headers:new AxiosHeaders(),data:{marker:'pass-through'}});
function http(config,status=401,errorCode='ACCESS_TOKEN_EXPIRED',data={success:false,statusCode:status,errorCode,message:'Synthetic failure'},headers={}){
 const response={config,status,statusText:'Failure',headers:new AxiosHeaders(headers),data};
 return new AxiosError('Internal transport message',undefined,config,undefined,response);
}
function setup(adapter,refresh=async()=>{}){
 const starts=deferred();let refreshCount=0, requests=0;
 const client=axios.create({adapter:c=>{requests++;return adapter(c,requests)}});
 const session=createRefreshCoordinator(()=>{refreshCount++;starts.resolve();return refresh()});
 const uninstall=installAuthInterceptor(client,session);
 return {client,session,uninstall,starts,refreshes:()=>refreshCount,requests:()=>requests,
 get:(opts={})=>client.get('/auth/me',{authReplay:'protected-read',...opts})};
}
const once401=async(c)=>{if(typeof c.transformRequest !== 'function')throw http(c);return ok(c)};
await test('1 success passes through',async()=>{
 let expected;const s=setup(async c=>expected=ok(c));assert.equal(await s.get(),expected);assert.equal(s.refreshes(),0);
});
await test('2–4 five eligible 401s share one refresh and replay once',async()=>{
 const gate=deferred();const s=setup(once401,()=>gate.promise);
 const pending=Promise.all(Array.from({length:5},()=>s.get()));
 await s.starts.promise;await new Promise(setImmediate);
 assert.equal(s.requests(),5);assert.equal(s.refreshes(),1);gate.resolve();
 assert.equal((await pending).length,5);assert.equal(s.requests(),10);assert.equal(s.refreshes(),1);
});
await test('5 late 401 uses refreshed revision',async()=>{
 const late=deferred();const s=setup(async(c,n)=>{if(n===1){await late.promise;throw http(c)}return once401(c)});
 const old=s.get();await s.get();late.resolve();await old;assert.equal(s.refreshes(),1);
});
await test('6 replay 401 stops',async()=>{const s=setup(async c=>{throw http(c)});await assert.rejects(s.get(),{statusCode:401});assert.equal(s.requests(),2)});
await test('7–8 and 19 cookie-writing, public, registration, payment, upload and protected mutation requests never replay',async()=>{
 const s=setup(async c=>{throw http(c)});
 for(const url of ['/auth/login','/AUTH/logout/','/auth/refresh','/auth/change-password','/auth/register/student','/auth/forgot-password','/students/drafts/current/activate','/otp/resend','/payments','/documents/upload']){
  await assert.rejects(s.client.post(url,{}, {authReplay:'replay-safe-mutation'}),{statusCode:401});
 }
 await assert.rejects(s.client.post('/students/profile',{}),{statusCode:401});assert.equal(s.refreshes(),0);
 const opted=setup(once401);
 await assert.rejects(opted.client.patch('/students/profile',{example:true},{authReplay:'replay-safe-mutation'}),{statusCode:401});
 assert.equal(opted.requests(),1);
 assert.equal(opted.refreshes(),0);
});
await test('9 HTTP 403 and unrelated 401 do not refresh',async()=>{
 for(const [status,code] of [[403,'ACCOUNT_BLOCKED'],[401,'SESSION_REVOKED'],[401,'OTHER']]){
 const s=setup(async c=>{throw http(c,status,code)});await assert.rejects(s.get(),{statusCode:status});assert.equal(s.refreshes(),0)}
});
await test('10 confirmed rejection emits once and later requests share outcome',async()=>{
 let events=[];const unsubscribe=subscribeToSessionEvents(e=>events.push(e));
 try{const s=setup(once401,async()=>{throw http({},401,'INVALID_REFRESH_TOKEN')});
 const results=await Promise.allSettled([s.get(),s.get()]);assert.equal(results[0].reason,results[1].reason);
 await assert.rejects(s.get(),{errorCode:'INVALID_REFRESH_TOKEN'});
 assert.equal(events.length,1);assert.equal(s.refreshes(),1);}
 finally{unsubscribe()}
});
await test('11–12 network, timeout, server and rate limits stay recoverable',async()=>{
 let events=0;const unsubscribe=subscribeToSessionEvents(()=>events++);
 try{for(const [error,expected] of [[new AxiosError('private','ERR_NETWORK'),{kind:'network'}],[new AxiosError('private','ETIMEDOUT'),{kind:'timeout'}],[http({},503,'INTERNAL_SERVER_ERROR'),{kind:'http',statusCode:503}],[http({},429,'RATE_LIMIT_EXCEEDED',undefined,{'Retry-After':'20'}),{kind:'http',retryAfterSeconds:20}]]){
 const s=setup(once401,async()=>{throw error});await assert.rejects(s.get(),expected);await assert.rejects(s.get(),expected);assert.equal(s.refreshes(),2);
 }assert.equal(events,0)}finally{unsubscribe()}
});
await test('13–14 cancellation of one waiter does not cancel refresh or replay it',async()=>{
 const gate=deferred(),abort=new AbortController(),s=setup(once401,()=>gate.promise);
 const first=assert.rejects(s.get({signal:abort.signal}),{kind:'cancelled'});const second=s.get();
 await s.starts.promise;await new Promise(setImmediate);abort.abort();await first;
 assert.equal(s.requests(),2);gate.resolve();await second;assert.equal(s.requests(),3);assert.equal(s.refreshes(),1);
 await assert.rejects(s.get({signal:AbortSignal.abort()}),{kind:'cancelled'});assert.equal(s.requests(),3);
});
await test('15–16 transitions invalidate queued retries and drain stale refresh success or failure',async()=>{
 for(const rejects of [false,true]){
 const gate=deferred(),s=setup(once401,()=>gate.promise);let moved=false,events=0;
 const unsubscribe=subscribeToSessionEvents(()=>events++);
 try{const old=assert.rejects(s.get(),{kind:'session-changed'});await s.starts.promise;
 const move=s.session.runSessionTransition(async()=>{moved=true});await new Promise(setImmediate);assert.equal(moved,false);
 if(rejects)gate.reject(http({},401,'SESSION_EXPIRED'));else gate.resolve();
 await old;await move;assert.equal(events,0);assert.equal(s.requests(),1);
 assert.deepEqual(s.session.snapshot(),{generation:1,revision:0});}
 finally{unsubscribe()}
 }
});
await test('Concurrent session transitions serialize callbacks and block refresh', async () => {
 const firstStarted = deferred();
 const releaseFirst = deferred();
 const order = [];
 const s = setup(once401);
 const old = s.session.snapshot();
 const first = s.session.runSessionTransition(async () => {
  order.push('first:start');
  firstStarted.resolve();
  await releaseFirst.promise;
  order.push('first:end');
 });
 await firstStarted.promise;
 const second = s.session.runSessionTransition(async () => { order.push('second'); });
 assert.equal(s.session.snapshot(), undefined);
 try {
  await assert.rejects(s.session.refresh(old), { kind: 'session-changed' });
  assert.deepEqual(order, ['first:start']);
  assert.equal(s.refreshes(), 0);
 } finally {
  releaseFirst.resolve();
  await Promise.all([first, second]);
 }
 assert.deepEqual(order, ['first:start', 'first:end', 'second']);
});
await test('A late 200 from the previous account must be discarded', async () => {
 const started = deferred();
 const response = deferred();
 const s = setup(async config => {
  started.resolve();
  await response.promise;
  return ok(config);
 });
 const request = s.get();
 await started.promise;
 await s.session.runSessionTransition(async () => {});
 response.resolve();
 await assert.rejects(request, { kind: 'session-changed' });
});

for (const [name, send] of [
 ['refresh-disabled protected read', s => s.get({ authReplay: 'disabled' })],
 ['protected mutation', s => s.client.patch('/students/profile', { example: true })],
]) {
 await test(`A late successful ${name} is discarded`, async () => {
  const started = deferred();
  const response = deferred();
  const s = setup(async config => {
   started.resolve();
   await response.promise;
   return ok(config);
  });
  const result = assert.rejects(send(s), { kind: 'session-changed' });
  await started.promise;
  await s.session.runSessionTransition(async () => {});
  response.resolve();
  await result;
  assert.equal(s.refreshes(), 0);
 });
}

await test('A successful replay retains original ownership during account replacement', async () => {
 const replayStarted = deferred();
 const releaseReplay = deferred();
 const s = setup(async (config, attempt) => {
  if (attempt === 1) throw http(config);
  replayStarted.resolve();
  await releaseReplay.promise;
  return ok(config);
 });
 const result = assert.rejects(s.get(), { kind: 'session-changed' });
 await replayStarted.promise;
 await s.session.runSessionTransition(async () => {});
 releaseReplay.resolve();
 await result;
 assert.equal(s.requests(), 2);
 assert.equal(s.refreshes(), 1);
});

await test('Logout blocks a late success and stops new protected requests before transport', async () => {
 const originalStarted = deferred();
 const originalResponse = deferred();
 const logoutStarted = deferred();
 const logoutResponse = deferred();
 const s = setup(async config => {
  if (config.url === '/auth/logout') {
   logoutStarted.resolve();
   await logoutResponse.promise;
  } else {
   originalStarted.resolve();
   await originalResponse.promise;
  }
  return ok(config);
 });
 const original = assert.rejects(s.get(), { kind: 'session-changed' });
 await originalStarted.promise;
 const logout = s.session.runSessionTransition(() => s.client.post('/auth/logout'));
 await logoutStarted.promise;
 await assert.rejects(s.get({ authReplay: 'disabled' }), { kind: 'session-changed' });
 originalResponse.resolve();
 await original;
 logoutResponse.resolve();
 assert.equal((await logout).status, 200);
 assert.equal(s.requests(), 2);
});

for (const [name, expire] of [
 ['confirmed refresh rejection', s => s.get()],
 ['protected session-expired response', s => s.get({ authReplay: 'disabled' })],
]) {
 await test(`Late success is discarded after ${name}`, async () => {
  const started = deferred();
  const response = deferred();
  const s = setup(async (config, attempt) => {
   if (attempt === 1) {
    started.resolve();
    await response.promise;
    return ok(config);
   }
   throw http(config, 401, name === 'confirmed refresh rejection' ? 'ACCESS_TOKEN_EXPIRED' : 'SESSION_EXPIRED');
  }, async () => { throw http({}, 401, 'SESSION_EXPIRED'); });
  const original = assert.rejects(s.get(), { kind: 'session-changed' });
  await started.promise;
  await assert.rejects(expire(s), { errorCode: 'SESSION_EXPIRED' });
  response.resolve();
  await original;
 });
}

await test('Obsolete failed responses cannot refresh, expose data, or expire the replacement session', async () => {
 for (const errorCode of ['ACCESS_TOKEN_EXPIRED', 'SESSION_REVOKED']) {
  const started = deferred();
  const response = deferred();
  const events = [];
  const unsubscribe = subscribeToSessionEvents(event => events.push(event));
  try {
   const s = setup(async config => {
    started.resolve();
    await response.promise;
    throw http(config, 401, errorCode, {
     success: false, statusCode: 401, errorCode, message: 'Previous account response',
    });
   });
   const original = assert.rejects(s.get(), error => {
    assert.equal(error.kind, 'session-changed');
    assert.doesNotMatch(JSON.stringify(error), /Previous account response/);
    return true;
   });
   await started.promise;
   await s.session.runSessionTransition(async () => {});
   response.resolve();
   await original;
   assert.equal(s.refreshes(), 0);
   assert.equal(events.length, 0);
  } finally {
   unsubscribe();
  }
 }
});

await test('Known public and cookie-writing routes still work during a transition', async () => {
 const s = setup(async config => ok(config));
 await s.session.runSessionTransition(async () => {
  for (const url of ['/auth/register/student', '/auth/login', '/auth/logout']) {
   assert.equal((await s.client.post(url)).status, 200);
  }
  assert.equal((await s.client.get('/health')).status, 200);
  await assert.rejects(s.client.get('/auth/login'), { kind: 'session-changed' });
  await assert.rejects(s.get({ authAttempt: { generation: 1, revision: 0, retried: true } }), { kind: 'session-changed' });
 });
 assert.equal(s.requests(), 4);
});

await test('Ambiguous authentication errors may refresh reads but never replay mutations', async () => {
 const s = setup(async (config, attempt) => {
  if (attempt < 4) throw http(config, 401, 'AUTHENTICATION_ERROR');
  return ok(config);
 });
 for (const authReplay of ['protected-read', 'replay-safe-mutation']) {
  await assert.rejects(s.client.patch('/students/profile', {}, { authReplay }), { errorCode: 'AUTHENTICATION_ERROR' });
 }
 assert.equal(s.requests(), 2);
 assert.equal(s.refreshes(), 0);
 assert.equal((await s.get()).status, 200);
 assert.equal(s.refreshes(), 1);
});

await test('Current-account reads and mutations survive while a separate registration request is in flight', async () => {
 const registrationResponse = deferred();
 const registrationStarted = deferred();
 const registration = axios.create({ adapter: async config => {
  registrationStarted.resolve();
  await registrationResponse.promise;
  return ok(config);
 } });
 installRegistrationInterceptor(registration);
 const draft = registration.get('/students/drafts/current');
 await registrationStarted.promise;
 const s = setup(async config => ok(config));
 await s.session.runSessionTransition(async () => {});
 assert.equal((await s.get({ authReplay: 'disabled' })).status, 200);
 assert.equal((await s.client.patch('/students/profile', {})).status, 200);
 registrationResponse.resolve();
 assert.equal((await draft).status, 200);
});
await test('17–18 registration 401 and 409 are independent and never replay',async()=>{
 for(const [status,code,kind] of [[401,'AUTHENTICATION_ERROR','registration-session'],[409,'CONFLICT','registration-conflict']]){
 let n=0;const client=axios.create({adapter:async c=>{n++;throw http(c,status,code)}});installRegistrationInterceptor(client);
 await assert.rejects(client.post('/otp/resend',{challengeId:'synthetic',revision:2}),{kind,errorCode:code});assert.equal(n,1);
 }
});
await test('20–22 validation and malformed errors only expose allowed fields',async()=>{
 const base={success:false,statusCode:400,message:'Validation failed',errorCode:'VALIDATION_ERROR',private:'hidden',errors:[{field:'body.email',message:'Invalid email',private:'hidden'}]};
 for(const body of [base,'<html>private</html>',undefined,{...base,errors:[{field:'bad'}]}]){
 const s=setup(async c=>{throw http(c,400,'VALIDATION_ERROR',body===undefined?null:body)});
 try{await s.client.post('/auth/login',{password:'synthetic'});assert.fail()}catch(error){
 assert.equal(error.statusCode,400);assert.equal(error.kind,body===base?'validation':'http');
 if(body===base)assert.deepEqual(error.errors,[{field:'body.email',message:'Invalid email'}]);
 assert.doesNotMatch(JSON.stringify(error),/private|synthetic|transport message|config|headers|stack/);
 }}
});
await test('23 interceptor installation idempotent and removable',async()=>{
 const s=setup(once401);assert.equal(s.uninstall,installAuthInterceptor(s.client,s.session));
 for(const kind of ['request','response']){let n=0;s.client.interceptors[kind].forEach(()=>n++);assert.equal(n,1)}
 s.uninstall();let n=0;s.client.interceptors.response.forEach(()=>n++);assert.equal(n,0);
 const registration=axios.create();assert.equal(installRegistrationInterceptor(registration),installRegistrationInterceptor(registration));
});
await test('24 configured adapter rejects external, traversal, override and double-encoded paths',async()=>{
 let sends=0;const env={fetch:async request=>{sends++;assert.equal(request.credentials,'include');assert.equal(request.redirect,'error');return new Response('{}',{headers:{'content-type':'application/json'}})}};
 for(const url of ['https://external.invalid/','//external.invalid/','/../escape','/%2e%2e/escape','/%252e%252e/escape','/path%2fescape','/path%5cescape']){
 await assert.rejects(authClient.get(url,{env}),{kind:'configuration'});}
 await assert.rejects(authClient.get('/auth/me',{env,baseURL:'https://external.invalid/'}),{kind:'configuration'});
 await authClient.get('/auth/me',{env});assert.equal(sends,1);
});

await test('The configured Fetch adapter preserves ownership for a late successful response', async () => {
 const sent = deferred();
 const release = deferred();
 const env = { fetch: async () => {
  sent.resolve();
  await release.promise;
  return new Response('{}', { headers: { 'content-type': 'application/json' } });
 } };
 const result = assert.rejects(authClient.get('/auth/me', { env }), { kind: 'session-changed' });
 await sent.promise;
 await runAuthSessionTransition(async () => {});
 release.resolve();
 await result;
});
}finally{await server.close()}
