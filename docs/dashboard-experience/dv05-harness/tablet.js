const { chromium } = require('playwright');
(async()=>{const b=await chromium.launch();
for(const [vp,h,touch] of [[1024,768,true]]){
const ctx=await b.newContext({viewport:{width:vp,height:h},hasTouch:touch,isMobile:touch});await ctx.addCookies([{name:'better-auth.session_token',value:'x',url:'http://localhost:6700'}]);const p=await ctx.newPage();
await p.goto('http://localhost:6700/dv05-harness?profile=admin&clock=in&banner=1',{waitUntil:'networkidle'}).catch(()=>{});await p.waitForTimeout(800);
await p.evaluate(()=>window.dispatchEvent(Object.assign(new Event('beforeinstallprompt'),{prompt:async()=>{},userChoice:Promise.resolve({outcome:'dismissed'})})));await p.waitForTimeout(300);
const r=await p.evaluate(()=>({coarse:matchMedia('(pointer: coarse)').matches,small:[...document.querySelectorAll('a[href],button,[role=tab],[role=switch]')].filter(e=>e.closest('aside,header')).filter(e=>{const r=e.getBoundingClientRect();return r.width>0&&r.height>0&&(r.height<44||r.width<44)&&getComputedStyle(e).visibility!=='hidden'&&r.width>1}).map(e=>(e.getAttribute('aria-label')||e.textContent).trim().slice(0,24)+' '+Math.round(e.getBoundingClientRect().width)+'x'+Math.round(e.getBoundingClientRect().height)),overflow:document.documentElement.scrollWidth>innerWidth}));
console.log(vp,touch,JSON.stringify(r));await ctx.close();}
await b.close()})();
