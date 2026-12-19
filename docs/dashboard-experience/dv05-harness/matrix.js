const { chromium } = require('playwright');
const fs=require('fs');
const axeSrc=fs.readFileSync(__dirname+'/node_modules/axe-core/axe.min.js','utf8');
const VPS=[320,360,390,414,768,1024,1280,1440];
const THEMES=['ocean','emerald','violet','rose','amber','teal','indigo','solarized','pine','kimbie','midnight','obsidian'];
const base='http://localhost:6700/dv05-harness';
const out={overflow:[],touch:[],collide:[],axe:[]};
(async()=>{
 const b=await chromium.launch();
 async function page(vp,theme,qs,rm){
  const ctx=await b.newContext({viewport:{width:vp,height:vp<768?800:900},reducedMotion:rm?'reduce':'no-preference',deviceScaleFactor:1,hasTouch:vp<1024});
  await ctx.addCookies([{name:'better-auth.session_token',value:'x',url:'http://localhost:6700'}]);
  await ctx.addInitScript(t=>{try{localStorage.setItem('arka-color-theme',t)}catch(e){}},theme);
  const p=await ctx.newPage();
  await p.goto(base+qs,{waitUntil:'networkidle',timeout:60000}).catch(()=>{});
  await p.waitForTimeout(600);
  return {ctx,p};
 }
 // 1. viewport matrix
 for(const vp of VPS){
  for(const qs of ['?profile=staff&clock=in&banner=1','?profile=admin&clock=done&banner=1','?profile=staff&data=empty&required=0']){
   const {ctx,p}=await page(vp,'ocean',qs);await p.evaluate(()=>window.dispatchEvent(Object.assign(new Event('beforeinstallprompt'),{prompt:async()=>{},userChoice:Promise.resolve({outcome:'dismissed'})})));await p.waitForTimeout(300);
   const r=await p.evaluate(()=>{
    const de=document.documentElement;
    const over=[...document.querySelectorAll('body *')].filter(e=>{const r=e.getBoundingClientRect();return r.width>0&&r.right>innerWidth+1&&getComputedStyle(e).position!=='fixed'&&!e.closest('[data-overflow-ok],[class*="overflow-x-auto"],[class*="overflow-hidden"],nav')}).slice(0,5).map(e=>e.tagName+'.'+(e.className||'').toString().slice(0,60)+' r='+Math.round(e.getBoundingClientRect().right));
    const small=[...document.querySelectorAll('a[href],button,[role=button],[role=tab],input,select,summary')].filter(e=>{const r=e.getBoundingClientRect();const cs=getComputedStyle(e);return r.width>0&&r.height>0&&cs.visibility!=='hidden'&&(r.height<44||r.width<44)}).map(e=>({t:e.tagName,txt:(e.getAttribute('aria-label')||e.textContent||'').trim().slice(0,30),w:Math.round(e.getBoundingClientRect().width),h:Math.round(e.getBoundingClientRect().height)}));
    // collisions between fixed elements
    const fx=[...document.querySelectorAll('body *')].filter(e=>getComputedStyle(e).position==='fixed'&&e.getBoundingClientRect().width>0).map(e=>({n:e.tagName+'.'+(e.className||'').toString().slice(0,50),r:e.getBoundingClientRect()}));
    const col=[];for(let i=0;i<fx.length;i++)for(let j=i+1;j<fx.length;j++){const a=fx[i].r,c=fx[j].r;if(a.left<c.right&&c.left<a.right&&a.top<c.bottom&&c.top<a.bottom&&!(fx[i].n.includes(fx[j].n)||fx[j].n.includes(fx[i].n)))col.push([fx[i].n,fx[j].n])}
    return {sw:de.scrollWidth,iw:innerWidth,over,small,col,fx:fx.map(f=>f.n)};
   });
   if(r.sw>r.iw||r.over.length)out.overflow.push({vp,qs,...r,small:undefined,col:undefined,fx:undefined});
   out.touch.push({vp,qs,small:r.small});
   if(r.col.length)out.collide.push({vp,qs,col:r.col});
   if(qs.includes('staff&clock=in'))out.fxs=out.fxs||{},out.fxs[vp]=r.fx;
   if(qs.includes('staff&clock=in'))await p.screenshot({path:__dirname+`/shots/after-${vp}.png`,fullPage:false});
   await ctx.close();
  }
 }
 fs.writeFileSync(__dirname+'/matrix.json',JSON.stringify(out,null,1));
 await b.close();
 console.log('overflow',out.overflow.length,'collide',out.collide.length);
 console.log(JSON.stringify(out.overflow.slice(0,6),null,1));
 console.log(JSON.stringify(out.collide.slice(0,6)));
 const agg={};out.touch.forEach(t=>t.small.forEach(s=>{const k=t.vp+'|'+s.t+'|'+s.txt+'|'+s.w+'x'+s.h;agg[k]=1}));
 console.log(Object.keys(agg).filter(k=>/^(390|1280)\|/.test(k)).join('\n'));
})();
