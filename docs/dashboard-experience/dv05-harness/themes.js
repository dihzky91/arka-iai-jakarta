const { chromium } = require('playwright');const fs=require('fs');
const axeSrc=fs.readFileSync(__dirname+'/node_modules/axe-core/axe.min.js','utf8');
const THEMES=['ocean','emerald','violet','rose','amber','teal','indigo','solarized','pine','kimbie','midnight','obsidian'];
(async()=>{const b=await chromium.launch();const res=[];
for(const t of THEMES)for(const vp of [390,1280]){
 const ctx=await b.newContext({viewport:{width:vp,height:vp<768?844:900},deviceScaleFactor:1});
 await ctx.addCookies([{name:'better-auth.session_token',value:'x',url:'http://localhost:6700'}]);
 await ctx.addInitScript(t=>localStorage.setItem('arka-color-theme',t),t);
 const p=await ctx.newPage();
 await p.goto('http://localhost:6700/dv05-harness?profile=admin&clock=in',{waitUntil:'networkidle',timeout:60000}).catch(()=>{});
 await p.waitForTimeout(700);
 const info=await p.evaluate(()=>({dt:document.documentElement.dataset.theme,dark:document.documentElement.classList.contains('dark')}));
 await p.evaluate(axeSrc=>{const s=document.createElement('script');s.textContent=axeSrc;document.head.appendChild(s)},axeSrc);
 const r=await p.evaluate(async()=>{const r=await axe.run('main,[data-widget]'.length?document:document,{runOnly:['color-contrast']});return r.violations.flatMap(v=>v.nodes.map(n=>({t:n.target.join(' ').slice(0,70),m:(n.any[0]?.message||'').slice(0,110)})))});
 res.push({theme:t,vp,...info,n:r.length,sample:r.slice(0,4)});
 if(vp===390||t==='ocean'||t==='obsidian'||t==='solarized')await p.screenshot({path:`shots/theme-${t}-${vp}.png`,fullPage:false});
 await ctx.close();}
fs.writeFileSync('themes.json',JSON.stringify(res,null,1));
res.forEach(r=>console.log(r.theme,r.vp,r.dt,'dark='+r.dark,'violations',r.n));
await b.close();})();
