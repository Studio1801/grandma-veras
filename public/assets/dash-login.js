/* The login screens of the Studio 1801 dashboard. The same file for every client: what differs comes from api/_client.js (window.DASH).

   DashLogin.start({
     open(me)   draw the dashboard. Runs once, after signing in. me = { who: 'a' (Studio 1801) or 'o' (the client), name }
     unsaved()  changes that weren't sent yet, as a list of [address, method, body]. When a login runs out they wait in this open page and go out
                after signing in again. Leave it out if every change is sent right away
   })
   DashLogin.ask(address, method, body)   for every private route. Gives back the answer, or throws with words for the person
   DashLogin.keep(name, value) and DashLogin.kept(name)   for customer details: only in this tab, and gone after signing out
   Mark the parts of the page that show private things with data-private. They are emptied when somebody is signed out.
   Never put customer details in localStorage. */
window.DashLogin=(()=>{
const C=window.DASH,$=id=>document.getElementById(id),P=C.id+'-private-';
const ex=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])),of=n=>ex(n)+'’s';
const day=t=>new Date(t).toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric'});
let me={},O={},began=false,out=false,held=[];
const keep=(k,v)=>{if(!out)try{sessionStorage.setItem(P+k,JSON.stringify(v))}catch(e){}},kept=k=>{try{return JSON.parse(sessionStorage.getItem(P+k))}catch(e){return null}};

/* takes everything private out of this browser: signing out, a login that ran out or was reset, and a device that was removed */
const wipe=()=>{out=true;for(const s of[sessionStorage,localStorage])Object.keys(s).filter(k=>k.startsWith(P)).forEach(k=>s.removeItem(k));document.querySelectorAll('[data-private]').forEach(x=>x.replaceChildren())};
const hold=()=>{if(began&&!out&&O.unsaved)held=O.unsaved()||[]};

const call=async(url,m='GET',b)=>{let r;try{r=await fetch(url,{method:m,cache:'no-store',headers:b?{'Content-Type':'application/json'}:{},body:b?JSON.stringify(b):undefined})}catch(e){throw new Error('You’re not online. Try again.')}return{s:r.status,ok:r.ok,x:await r.json().catch(()=>({}))}};
const stop=()=>Object.assign(new Error('Signed out.'),{out:1});
/* once somebody is signed out, nothing that is still running may save: an emptied page must never look like deleted work */
const ask=async(url,m,b,again)=>{if(out&&!again)throw stop();const{s,ok,x}=await call(url,m,b);
  if(s===404){lost();throw stop()}if(s===401){gate();throw stop()}if(s===403&&x.need==='choose'){wipe();$('g2')||choose();throw stop()}
  if(out&&!again)throw stop();if(!ok)throw new Error(x.error||'That didn’t work. Try again.');return x};

/* one card for every screen. go() returns nothing when it worked, or [what to say, which box] */
const under=on=>[...document.body.children].forEach(x=>{if(x.id!=='gate'&&!/^(SCRIPT|STYLE)$/.test(x.tagName))x.inert=on});
let from=null;
const box=(id,label,type,ac,tip)=>`<div class="gf"><label for="${id}">${label}</label><input id="${id}" type="${type}" autocomplete="${ac}" ${type==='text'?'autocapitalize="none" autocorrect="off" spellcheck="false" ':''}aria-describedby="${tip?id+'t ':''}gerr" required>${tip?`<small id="${id}t">${tip}</small>`:''}</div>`;
const card=(inner,go,btn,busy,back,backT='Cancel')=>{const g=$('gate');if(g.hidden)from=document.activeElement;g.hidden=false;document.body.classList.add('locked');under(true);
  g.innerHTML=`<form class="gbox" novalidate><img src="${ex(C.logo)}" alt="${ex(C.shop)}">${inner}<p class="gerr" id="gerr" role="alert"></p><button class="gbtn" id="gin">${btn}</button>${back?`<button type="button" class="gback" id="gback">${backT}</button>`:''}</form>`;
  const f=g.firstChild,W=[...f.querySelectorAll('[type=password]')],bad=(t,id)=>{$('gerr').textContent=t;const x=id&&$(id);f.querySelectorAll('input').forEach(i=>i.toggleAttribute('aria-invalid',i===x));if(x){x.setAttribute('aria-invalid','true');x.focus();x.select()}};
  if(W.length){const s=document.createElement('button');s.type='button';s.id='gshow';s.textContent=W.length>1?'Show passwords':'Show password';W[W.length-1].closest('.gf').append(s);s.onclick=()=>{const h=W[0].type==='password';W.forEach(p=>p.type=h?'text':'password');s.textContent=s.textContent.replace(/Show|Hide/,h?'Hide':'Show')}}
  if(back)$('gback').onclick=back;
  f.onsubmit=async e=>{e.preventDefault();const none=[...f.querySelectorAll('input:not([readonly])')].find(i=>!i.value.trim());if(none)return bad(`Fill in “${f.querySelector(`label[for=${none.id}]`).textContent}”.`,none.id);const b=$('gin');b.disabled=true;b.textContent=busy;$('gerr').textContent='';let r;try{r=await go()}catch(x){if(x.out)return;r=[x.message]}if(r){b.disabled=false;b.textContent=btn;bad(...r)}};
  (f.querySelector('input')||$('gin')).focus()};
const shut=()=>{const g=$('gate');g.hidden=true;g.innerHTML='';document.body.classList.remove('locked');under(false);if(from&&from.isConnected)from.focus();from=null};
const never=()=>new Promise(()=>{});

/* in: the first time the dashboard is drawn. After that, what was held goes out and the page starts fresh */
const into=async()=>{if(!began){out=false;shut();return open()}hold();while(held.length){const[u,m,b]=held[0];await ask(u,m,b,1);held.shift()}location.reload();return never()};
const send=async(m,b)=>{const{s,ok,x}=await call('/api/login',m,b||{});if(s===404){lost();return never()}return{...x,good:ok,error:x.error||'That didn’t work. Try again.'}};
const gate=()=>{if(!$('gate').hidden&&$('gu'))return;hold();wipe();card(`<h1>Your dashboard</h1>${box('gu','Username','text','username')}${box('gp','Password','password','current-password')}`,async()=>{const r=await send('POST',{username:$('gu').value,password:$('gp').value});if(!r.good)return[r.error,'gp'];return r.first?choose():into()},'Sign in','Signing in…');$('gin').insertAdjacentHTML('afterend',`<p class="gfoot">Forgot it? ${ex(C.help)}.</p>`)};
const choose=again=>card(`<h1>${again?'Change your login':`Welcome, ${ex(C.owner)}`}</h1><p>${again?'You’ll use the new ones from now on.':'Choose your own username and password. You’ll use these from now on.'}</p>${again?box('gn','Password you have now','password','current-password'):''}${box('gu',again?'New username':'Username','text','username','Letters and numbers, no spaces.')}${box('gp',again?'New password':'Password','password','new-password','At least 8 characters.')}${box('g2','Type the password again','password','new-password')}`,
  async()=>{if($('gp').value!==$('g2').value)return['The two passwords don’t match.','g2'];const r=await send('PUT',{username:$('gu').value.trim().toLowerCase(),password:$('gp').value,...(again?{now:$('gn').value}:{})});if(!r.good)return[r.error,{name:'gu',pass:'gp',now:'gn'}[r.at]];return into()},again?'Save my new login':'Save and open my dashboard','Saving…',again&&shut);
const lost=()=>{if($('glost'))return;wipe();card(`<h1 id="glost">This device needs an invite</h1><p>It can’t open the dashboard anymore. ${ex(C.help)} for a new invite.</p>`,()=>{location.reload();return never()},'Try again','One moment…')};

/* Studio 1801 only: the client forgot their login */
const reset=async()=>{me=(await ask('/api/me')).me;const n=me.owner;card(`<h1>${of(C.owner)} login</h1>${n?`<p>The username is <b>${ex(n)}</b>. Only ${ex(C.owner)} knows the password.</p><p>If it’s forgotten, reset it. The login stops working right away. ${ex(C.owner)} signs in with the starter username and password, then chooses new ones.</p>`:`<p>${ex(C.owner)} hasn’t chosen a login yet, and still has the starter username and password.</p>`}`,
  async()=>{if(n){const r=await send('PATCH');if(!r.good)return[r.error]}shut()},n?'Reset the login':'OK','One moment…',n&&shut)};
/* Studio 1801 only: which phones and computers can open the dashboard at all */
const devs=async()=>{const x=await ask('/api/device'),row=(d,k,s)=>`<li><span><b>${ex(d.name)}</b><small>${s}</small></span>${d.here?'':`<button type="button" data-${k}="${d.id}" data-n="${ex(d.name)}" aria-label="${k==='rid'?'Remove':'Cancel the invite for'} ${ex(d.name)}">${k==='rid'?'Remove':'Cancel'}</button>`}</li>`;
  card(`<h1>Approved devices</h1><p>Only these can open the dashboard. Everyone else sees “Page not found”.</p><ul class="gdev">${x.devices.map(d=>row(d,'rid',d.here?'This device':`Last used ${day(d.seen)}`)).join('')}${x.invites.map(d=>row(d,'inv',`Invite not used yet, made ${day(d.at)}`)).join('')}</ul>${box('gn','Invite another device','text','off',`Whose is it? For example, ${of(C.owner)} phone.`)}`,
    async()=>link(await ask('/api/device','PUT',{name:$('gn').value})),'Make an invite link','Making it…',shut,'Close');
  $('gate').querySelectorAll('.gdev button').forEach(b=>b.onclick=()=>drop(b.dataset))};
const link=r=>{card(`<h1>Invite for ${ex(r.name)}</h1><p>Send this link to them. It works once, within ${r.days} days. They should open it in the browser they’ll use for the dashboard.</p><div class="gf"><label for="glink">Invite link</label><input id="glink" type="text" readonly></div>`,async()=>{const i=$('glink');i.select();try{await navigator.clipboard.writeText(i.value);return['Copied. We can’t show this link again.']}catch(e){return['Press and hold the link to copy it.']}},'Copy the link','Copying…',()=>devs(),'Back to devices');$('glink').value=`${location.origin}/join#${r.code}`};
const drop=d=>{const inv=!!d.inv;card(`<h1>${inv?'Cancel this invite?':'Remove this device?'}</h1><p><b>${ex(d.n)}</b> ${inv?'won’t be able to use the link.':'stops working right away. To get back in, it needs a new invite.'}</p>`,async()=>{await ask('/api/device','DELETE',inv?{invite:d.inv}:{id:d.rid});return devs()},inv?'Yes, cancel it':'Yes, remove it','One moment…',()=>devs(),'Keep it')};

const oops=e=>e.out||card(`<h1>One moment</h1><p>${ex(e.message)}</p>`,()=>{location.reload();return never()},'Try again','One moment…');
const open=async()=>{try{me=(await ask('/api/me')).me}catch(e){return oops(e)}
  began=true;$('dl-devs').hidden=me.who!=='a';$('dl-login').hidden=$('dl-out').hidden=false;$('dl-login').textContent=me.who==='a'?`${C.owner}’s login`:'Change your login';O.open&&O.open(me)};
const start=o=>{O=o||{};
  $('dl-devs').onclick=()=>devs().catch(oops);$('dl-login').onclick=()=>me.who==='a'?reset().catch(oops):choose(1);
  $('dl-out').onclick=async()=>{hold();try{while(held.length){const[u,m,b]=held[0];await ask(u,m,b);held.shift()}}catch(e){if(e.out)return;held=[];return card('<h1>Not saved yet</h1><p>Some changes didn’t get through. Go back and try again, or sign out without them.</p>',async()=>{await leave()},'Sign out anyway','Signing out…',shut,'Go back')}await leave()};
  /* notices a removed device or a login that ran out, also when nobody is pressing anything */
  setInterval(()=>{if(began&&!out&&!document.hidden)ask('/api/me').catch(()=>{})},15000);
  document.addEventListener('visibilitychange',()=>{if(began&&!out&&!document.hidden)ask('/api/me').catch(()=>{})});
  addEventListener('beforeunload',e=>{if(held.length||began&&!out&&O.unsaved&&(O.unsaved()||[]).length){e.preventDefault();e.returnValue=''}});
  return open()};
const leave=async()=>{await call('/api/login','DELETE').catch(()=>{});wipe();location.reload();return never()};
return{start,ask,keep,kept}})();
