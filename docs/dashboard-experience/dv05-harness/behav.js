const { chromium } = require('playwright');
(async()=>{const b=await chromium.launch();const out={};
async function mk(vp,opts={}){const ctx=await b.newContext({viewport:{width:vp,height:vp<768?844:900},hasTouch:vp<768,...opts});await ctx.addCookies([{name:'better-auth.session_token',value:'x',url:'http://localhost:6700'}]);const p=await ctx.newPage();return {ctx,p}}
const U='http://localhost:6700/dv05-harness?profile=admin&clock=in';
for(const vp of [390,1280]){
 const {ctx,p}=await mk(vp);await p.goto(U,{waitUntil:'networkidle'}).catch(()=>{});await p.waitForTimeout(500);
 const order=()=>p.evaluate(()=>[...document.querySelectorAll('[role=dialog] [aria-label^="Ubah urutan"]')].map(e=>e.getAttribute('aria-label').replace('Ubah urutan ','')));
 await p.getByRole('button',{name:'Atur Tampilan'}).first().click();await p.waitForTimeout(500);
 const o1=await order();
 // keyboard reorder
 const h=p.locator('[role=dialog] [aria-label^="Ubah urutan"]').first();await h.focus();await p.keyboard.press('Space');await p.keyboard.press('ArrowDown');await p.keyboard.press('Space');await p.waitForTimeout(400);
 const o2=await order();
 // pointer drag (mouse on desktop; touch via CDP not supported -> mouse events)
 const hs=p.locator('[role=dialog] [aria-label^="Ubah urutan"]');const a=await hs.nth(2).boundingBox(),c=await hs.nth(0).boundingBox();
 await p.mouse.move(a.x+20,a.y+20);await p.mouse.down();await p.mouse.move(a.x+20,a.y+10,{steps:3});await p.mouse.move(c.x+20,c.y+5,{steps:10});await p.mouse.up();await p.waitForTimeout(400);
 const o3=await order();
 const dlg=await p.locator('[role=dialog]').first().boundingBox();
 const save=p.getByRole('button',{name:/Simpan/}).first();const sb=await save.boundingBox().catch(()=>null);
 const sw=await p.locator('[role=dialog] [role=switch]').first().boundingBox();
 out['drawer'+vp]={o1:o1.slice(0,4),kbd:o2.slice(0,4),kbdChanged:JSON.stringify(o1)!==JSON.stringify(o2),mouse:o3.slice(0,4),mouseChanged:JSON.stringify(o2)!==JSON.stringify(o3),dlg,saveBox:sb,vh:p.viewportSize().height,switchBox:sw};
 await p.screenshot({path:`shots/drawer-${vp}.png`});
 await p.keyboard.press('Escape');await ctx.close();
}
// reduced motion
{const {ctx,p}=await mk(390,{reducedMotion:'reduce'});await p.goto(U,{waitUntil:'networkidle'}).catch(()=>{});
 out.reduced=await p.evaluate(()=>({mq:matchMedia('(prefers-reduced-motion: reduce)').matches,animating:document.getAnimations().filter(a=>a.playState==='running'&&a.effect?.target?.closest&&!a.effect.target.closest('svg')).map(a=>(a.animationName||a.transitionProperty||'?')+':'+(a.effect.target.className||'').toString().slice(0,40)).slice(0,6)}));
 await ctx.close();}
// offline + resume
{const {ctx,p}=await mk(390);await p.goto(U,{waitUntil:'networkidle'}).catch(()=>{});await p.waitForTimeout(500);
 await ctx.setOffline(true);await p.waitForTimeout(500);
 const before=await p.evaluate(()=>document.querySelectorAll('[data-widget]').length);
 await p.evaluate(()=>{Object.defineProperty(document,'visibilityState',{value:'hidden',configurable:true});document.dispatchEvent(new Event('visibilitychange'));Object.defineProperty(document,'visibilityState',{value:'visible',configurable:true});document.dispatchEvent(new Event('visibilitychange'));window.dispatchEvent(new Event('focus'));window.dispatchEvent(new Event('online'))});
 await p.waitForTimeout(1500);
 const after=await p.evaluate(()=>({w:document.querySelectorAll('[data-widget]').length,sw:document.documentElement.scrollWidth,iw:innerWidth,txt:document.body.innerText.includes('Agenda Hari Ini')}));
 out.offline={before,after};
 // navigate while offline
 const r=await p.goto(U,{timeout:8000}).then(x=>x&&x.status()).catch(e=>'ERR '+e.message.slice(0,60));out.offlineReload=r;
 await ctx.close();}
console.log(JSON.stringify(out,null,1));await b.close();})();
