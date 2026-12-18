const { chromium } = require('playwright');const fs=require('fs');
const tag=process.argv[2];fs.mkdirSync('shots/'+tag,{recursive:true});
(async()=>{const b=await chromium.launch();const res={};
for(const [vp,h] of [[390,844],[1280,900]]){
 const ctx=await b.newContext({viewport:{width:vp,height:h},deviceScaleFactor:2,hasTouch:vp<768});
 await ctx.addCookies([{name:'better-auth.session_token',value:'x',url:'http://localhost:6700'}]);
 const p=await ctx.newPage();
 await p.goto('http://localhost:6700/dv05-harness?profile=staff&clock=in',{waitUntil:'networkidle'}).catch(()=>{});await p.waitForTimeout(800);
 await p.evaluate(()=>window.dispatchEvent(Object.assign(new Event('beforeinstallprompt'),{prompt:async()=>{},userChoice:Promise.resolve({outcome:'dismissed'})})));await p.waitForTimeout(400);
 await p.screenshot({path:`shots/${tag}/top-${vp}.png`});
 await p.evaluate(()=>{const m=document.querySelector('main')||document.body;[document.scrollingElement,m,...document.querySelectorAll('*')].forEach(e=>{if(e&&e.scrollHeight>e.clientHeight+50&&getComputedStyle(e).overflowY!=='visible'||e===document.scrollingElement)e.scrollTop=1e6})});
 await p.waitForTimeout(400);
 await p.screenshot({path:`shots/${tag}/bottom-${vp}.png`});
 res[vp]=await p.evaluate(()=>{const nav=document.querySelector('nav[class*="lg:hidden"]');const last=[...document.querySelectorAll('[data-widget]')].pop();const chat=document.querySelector('a[aria-label="Buka Chat Internal"]');const pwa=[...document.querySelectorAll('div')].find(d=>d.textContent.startsWith('Install Aplikasi ARKA')&&d.className.includes('rounded-2xl'));const r=e=>e&&e.getBoundingClientRect().toJSON();return {navTop:nav&&nav.getBoundingClientRect().top,lastBottom:last&&last.getBoundingClientRect().bottom,chat:r(chat),pwa:r(pwa)}});
 await ctx.close();}
console.log(tag,JSON.stringify(res));await b.close();})();
