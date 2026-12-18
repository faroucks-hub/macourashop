const AUTH_COOKIE='__Host-macoura-client';
const REFRESH_COOKIE='__Host-macoura-refresh';
const ADMIN_COOKIE='__Host-macoura-manager';
const IDLE=7200, MAX=28800;
function sessionId(token){try{return JSON.parse(atob(token.split('.')[1].replace(/-/g,'+').replace(/_/g,'/'))).session_id||''}catch{return ''}}
async function managerKey(env){
 const secret=env.ADMIN_SESSION_SECRET||env.SUPABASE_SERVICE_ROLE_KEY;
 if(!secret||secret.length<32)return null;
 return crypto.subtle.importKey('raw',new TextEncoder().encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign','verify']);
}
export async function managerSession(req,env,user){
 const sid=sessionId(sessionToken(req)),parts=cookieValue(req,ADMIN_COOKIE).split('.');
 if(!sid||parts.length!==3||!/^\d{1,12}$/.test(parts[0])||!/^\d{1,12}$/.test(parts[1])||!/^[a-f0-9]{64}$/.test(parts[2]))return null;
 const [start,last,mac]=parts,now=Math.floor(Date.now()/1000),expires=Math.min(+start+MAX,+last+IDLE);
 if(+start>+last||+last>now||expires<=now)return null;
 const key=await managerKey(env);
 if(!key||!await crypto.subtle.verify('HMAC',key,Uint8Array.from(mac.match(/../g),v=>parseInt(v,16)),new TextEncoder().encode(JSON.stringify([sid,user,start,last]))))return null;
 return {start:+start,expires};
}
async function managerCookie(env,sid,user,start){
 const now=Math.floor(Date.now()/1000),key=await managerKey(env);
 if(!sid||!key)throw authError('La session gérant est indisponible.',503);
 start??=now;
 const expires=Math.min(start+MAX,now+IDLE);
 if(expires<=now)throw authError('Session gérant expirée.',401);
 const mac=await crypto.subtle.sign('HMAC',key,new TextEncoder().encode(JSON.stringify([sid,user,String(start),String(now)])));
 const hex=Array.from(new Uint8Array(mac),v=>v.toString(16).padStart(2,'0')).join('');
 return {expires,header:cookie(ADMIN_COOKIE,[start,now,hex].join('.'),expires-now)};
}
export async function managerActivity(req,env,user,current){
 const next=await managerCookie(env,sessionId(sessionToken(req)),user,current.start);
 return Response.json({expires:next.expires},{headers:{'cache-control':'no-store','set-cookie':next.header}});
}
const AUTH_ORIGIN='https://macourashop.faroucks.chatgpt.site';
const authOrigin=env=>String(env.SITE_ORIGIN||AUTH_ORIGIN).replace(/\/$/,'');
export function authConfigured(env){return /^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(env.CUSTOMER_AUTH_URL||'')&&!!String(env.CUSTOMER_AUTH_PUBLIC_KEY||'').trim()}
function authError(message,status=400){return Object.assign(new Error(message),{status})}
function cookieValue(req,name){const part=(req.headers.get('cookie')||'').split(';').map(s=>s.trim()).find(s=>s.startsWith(name+'='));return part?.slice(name.length+1)||''}
function sessionToken(req){return cookieValue(req,AUTH_COOKIE)}
function refreshToken(req){return cookieValue(req,REFRESH_COOKIE)}
async function provider(env,path,method='GET',body,token){
 if(!authConfigured(env))throw authError('L’inscription par e-mail est en cours de configuration.',503);
 let res;
 try{res=await fetch(env.CUSTOMER_AUTH_URL+'/auth/v1'+path,{method,headers:{apikey:String(env.CUSTOMER_AUTH_PUBLIC_KEY).trim(),'content-type':'application/json',...(token?{authorization:'Bearer '+token}:{})},body:body?JSON.stringify(body):undefined})}
 catch{throw authError('Le service de connexion est temporairement indisponible.',503)}
 const data=await res.json().catch(()=>({}));
 if(!res.ok){
  const code=String(data.error_code||data.code||'').toLowerCase();
  const message=res.status===429?'Trop de tentatives. Réessayez plus tard.':
   code==='email_not_confirmed'?'Votre adresse e-mail n’est pas encore confirmée. Ouvrez l’e-mail de confirmation reçu lors de l’inscription.':
   code==='invalid_credentials'?'Adresse e-mail ou mot de passe incorrect. Utilisez « Mot de passe oublié » si nécessaire.':
   'Connexion impossible. Vérifiez vos informations ou demandez un nouveau mot de passe.';
  throw authError(message,res.status===429?429:res.status===401?401:400);
 }
 return data;
}
function publicUser(u){if(!u?.id||!u?.email_confirmed_at)return null;return {id:'customer:'+u.id,email:u.email,name:String(u.user_metadata?.name||'').slice(0,100),phone:String(u.user_metadata?.phone||'').slice(0,30)}}
export async function customerIdentity(req,env){
 const token=sessionToken(req);if(!token||!authConfigured(env))return null;
 try{return publicUser(await provider(env,'/user','GET',undefined,token))}catch{return null}
}
function cookie(name,value,age){return name+'='+value+'; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age='+age}
function authReply(data,session,clear=false){
 const headers=new Headers({'content-type':'application/json; charset=utf-8','cache-control':'no-store'});
 if(clear){headers.append('set-cookie',cookie(AUTH_COOKIE,'',0));headers.append('set-cookie',cookie(REFRESH_COOKIE,'',0));headers.append('set-cookie',cookie(ADMIN_COOKIE,'',0))}
 else if(session){const accessAge=Math.max(60,Math.min(Number(session.expires_in)||3600,3600));headers.append('set-cookie',cookie(AUTH_COOKIE,session.access_token,accessAge));if(session.refresh_token)headers.append('set-cookie',cookie(REFRESH_COOKIE,session.refresh_token,60*60*24*30))}
 return new Response(JSON.stringify(data),{headers});
}
async function renewableSession(req,env){
 let user=await customerIdentity(req,env);if(user)return {user,session:null};
 const refresh=refreshToken(req);if(!refresh||!authConfigured(env))return {user:null,session:null};
 try{const session=await provider(env,'/token?grant_type=refresh_token','POST',{refresh_token:refresh});user=publicUser(session.user);if(!user||!session.access_token)return {user:null,session:null};return {user,session}}catch{return {user:null,session:null}}
}
function emailValue(b){const email=String(b.email||'').trim().toLowerCase();if(email.length>254||!/^\S+@\S+\.\S+$/.test(email))throw authError('Indiquez une adresse e-mail valide.');return email}
function passwordValue(b){if(typeof b.password!=='string'||b.password.length<8||b.password.length>20)throw authError('Utilisez un mot de passe de 8 à 20 caractères.');return b.password}
function authClientIp(req){
 const value=req.headers.get('x-vercel-forwarded-for')||req.headers.get('x-forwarded-for')||req.headers.get('cf-connecting-ip')||'';
 return value.split(',')[0].trim().slice(0,100)||'unknown';
}
async function throttle(req,env,action,email){
 const ip=authClientIp(req);
 try{
  for(const [value,max] of [[ip,30],[email||ip,6]]){
   const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode('auth:'+action+':'+value)))).map(v=>v.toString(16).padStart(2,'0')).join('');
   const row=await env.DB.prepare('INSERT INTO tracking_limits(id,window,attempts) VALUES(?,?,1) ON CONFLICT(id) DO UPDATE SET attempts=CASE WHEN window=excluded.window THEN attempts+1 ELSE 1 END,window=excluded.window RETURNING attempts').bind(hash,Math.floor(Date.now()/900000)).first();
   if(row.attempts>max)throw authError('Trop de tentatives. Réessayez dans 15 minutes.',429);
  }
 }catch(error){
  if(error?.status===429)throw error;
  // Supabase Auth applique aussi ses propres limites. Une table locale de
  // limitation indisponible ne doit pas bloquer toutes les connexions.
  console.error('Auth throttle unavailable',error);
 }
}
export async function customerAuthApi(req,env){
 const action=new URL(req.url).pathname.split('/').pop();
 const google=authConfigured(env)&&env.CUSTOMER_GOOGLE_ENABLED==='true',pkce='__Host-macoura-google';
 if(req.method==='GET'&&action==='google'&&google){
  const verifier=Array.from(crypto.getRandomValues(new Uint8Array(32)),v=>v.toString(16).padStart(2,'0')).join('');
  const hash=new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(verifier)));
  const challenge=btoa(String.fromCharCode(...hash)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
  const url=new URL(env.CUSTOMER_AUTH_URL+'/auth/v1/authorize');
  url.search=new URLSearchParams({provider:'google',redirect_to:authOrigin(env)+'/api/auth/google-callback',code_challenge:challenge,code_challenge_method:'s256'});
  return new Response(null,{status:303,headers:{location:url.href,'set-cookie':cookie(pkce,verifier,600),'cache-control':'no-store','referrer-policy':'no-referrer'}});
 }
 if(req.method==='GET'&&action==='google-callback'&&google){
  const verifier=cookieValue(req,pkce), code=new URL(req.url).searchParams.get('code');
  let session;
  try{
   if(verifier&&code&&code.length<=512){
    const s=await provider(env,'/token?grant_type=pkce','POST',{auth_code:code,code_verifier:verifier});
    if(s.access_token&&s.refresh_token&&publicUser(s.user)&&s.user.email?.toLowerCase()!==env.ADMIN_EMAIL?.trim().toLowerCase())session=s;
   }
  }catch{}
  const response=authReply({},session);
  response.headers.append('set-cookie',cookie(pkce,'',0));
  if(session)response.headers.append('set-cookie',cookie(ADMIN_COOKIE,'',0));
  response.headers.set('location',authOrigin(env)+'/#compte'+(session?'':'?google=error'));
  response.headers.set('referrer-policy','no-referrer');
  return new Response(null,{status:303,headers:response.headers});
 }
 if(req.method==='GET'&&action==='session'){const current=await renewableSession(req,env);return authReply({configured:authConfigured(env),google,customer:current.user},current.session,!current.user&&(!!sessionToken(req)||!!refreshToken(req)))}
 if(req.method!=='POST')throw authError('Méthode refusée.',405);
 if(req.headers.get('origin')!==authOrigin(env))throw authError('Origine refusée.',403);
 if(!req.headers.get('content-type')?.includes('application/json'))throw authError('Format invalide.');
 const raw=await req.text();if(raw.length>8192)throw authError('Formulaire trop volumineux.');
 let b;try{b=JSON.parse(raw)}catch{throw authError('Formulaire invalide.')}
 if(action==='logout'){const token=sessionToken(req);if(token&&authConfigured(env)){try{await provider(env,'/logout','POST',{},token)}catch{}}return authReply({ok:true},null,true)}
 if(!authConfigured(env))throw authError('L’inscription par e-mail est en cours de configuration.',503);
 if(['signup','login','recover'].includes(action)){
 const email=emailValue(b);await throttle(req,env,action,email);
 if(action==='recover'){try{await provider(env,'/recover?redirect_to='+encodeURIComponent(authOrigin(env)+'/#compte'),'POST',{email})}catch(e){if(e.status===429)throw e}return authReply({message:'Demande enregistrée. Si cette adresse correspond à un compte, vérifiez votre boîte de réception et vos courriers indésirables.'})}
 if(action==='signup'){const password=passwordValue(b),name=String(b.name||'').trim();if(name.length<2||name.length>100)throw authError('Indiquez votre nom (2 à 100 caractères).');await provider(env,'/signup','POST',{email,password,data:{name}});return authReply({message:'Consultez votre messagerie pour confirmer votre inscription. Si vous avez déjà un compte, connectez-vous ou réinitialisez votre mot de passe.'})}
 const session=await provider(env,'/token?grant_type=password','POST',{email,password:passwordValue(b)});if(!session.access_token||!session.refresh_token||!session.user?.email_confirmed_at)throw authError('Confirmez votre adresse e-mail avant de vous connecter.');const admin=!!env.ADMIN_EMAIL&&email===env.ADMIN_EMAIL.trim().toLowerCase();
 const response=authReply({ok:true,admin},session);
 if(admin){const grant=await managerCookie(env,sessionId(session.access_token),publicUser(session.user).id);response.headers.append('set-cookie',grant.header)}
 else response.headers.append('set-cookie',cookie(ADMIN_COOKIE,'',0));
 return response;
 }
 if(action==='verify'){
 await throttle(req,env,action);if(!['signup','recovery'].includes(b.type)||typeof b.token_hash!=='string'||!/^[a-f0-9]{32,128}$/.test(b.token_hash))throw authError('Lien invalide.');
 const s=await provider(env,'/verify','POST',{token_hash:b.token_hash,type:b.type});if(!s.access_token||!s.refresh_token||!s.user?.email_confirmed_at)throw authError('Lien invalide ou expiré.');return authReply({ok:true,recovery:b.type==='recovery'},s);
 }
 const current=await renewableSession(req,env),user=current.user;if(!user)throw authError('Votre session a expiré. Reconnectez-vous.',401);
 const token=current.session?.access_token||sessionToken(req);
 if(action==='password'){await throttle(req,env,action,user.id);await provider(env,'/user','PUT',{password:passwordValue(b)},token);try{await provider(env,'/logout','POST',{},token)}catch{}return authReply({message:'Mot de passe enregistré. Connectez-vous avec votre nouveau mot de passe.'},null,true)}
 if(action==='profile'){const name=String(b.name||'').trim(),phone=String(b.phone||'').trim();if(name.length<2||name.length>100||phone.length>30||(phone&&!/^[+\d\s().-]{6,30}$/.test(phone)))throw authError('Vérifiez le nom et le téléphone.');await provider(env,'/user','PUT',{data:{name,phone}},token);return authReply({ok:true},current.session)}
 throw authError('Page introuvable.',404);
}
