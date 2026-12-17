const { chromium } = require("@playwright/test");
const assert = require('node:assert/strict');
const fs = require('node:fs');
const base = 'http://127.0.0.1:3000';
const out = '../eval/verification/2026-12-18/avatar-illustration/';
(async()=>{
 const browser=await chromium.launch({channel:"chrome"});
 try {
 const page=await browser.newPage();
 const failures=[];
 page.on("response",res=>{if(res.status()>=400 && res.request().resourceType()==='image')failures.push(res.url());});
 for (const [width,height] of [[1440,900],[390,844],[320,640],[768,1024]]) {
   await page.setViewportSize({width,height});
   await page.goto(base+"/",{waitUntil:'networkidle'});
   const links=await page.locator('link[rel="icon"]').evaluateAll(xs=>xs.map(x=>x.href));
   console.log("icons",links);
   assert(links.some(x=>x.includes("/icon.png")));
   assert(links.some(x=>x.includes("/favicon.ico")));
   for (const url of links) {
    const r=await page.request.get(url);
    assert.equal(r.status(),200);
    const path=new URL(url).pathname;
    assert((await r.body()).equals(fs.readFileSync('app'+path)),path+' differs from new build');
    assert((r.headers()['content-type']||'').startsWith('image/'));
   }
   const logo=page.locator('.brand img');
   assert.equal(await logo.getAttribute('src'),'/icon.png');
   assert.equal(await logo.evaluate(n=>n.naturalWidth),144);
   const info=await page.evaluate(()=>[document.documentElement.scrollWidth,document.querySelector(".brand").getBoundingClientRect().height,document.querySelector(".brand img").offsetWidth]);
   console.log('home',width,info);
   assert.equal(info[0],width);
   await page.locator('header').screenshot({path:out+'header-'+width+'.png'});
   if(width===390||width===1440) {
    for (const path of ["about","account"]) {
      await page.goto(base+"/"+path,{waitUntil:'networkidle'});
      const portrait=page.locator(path==='about'?'.portrait':'.account-portrait');
      const image=await portrait.evaluate(async el=>{
        const img=new Image();
        img.src=getComputedStyle(el).backgroundImage.split('"')[1];
        await img.decode();
        return [img.src,img.naturalWidth,el.offsetWidth];
      });
      console.log(width,path,image);
      assert(image[0].endsWith('/nou-portrait.webp'));
      assert.equal(image[1],600);
      await page.screenshot({path:out+path+'-'+width+'.png'});
    }
   }
 }
 for(const path of ["maintenance","missing-page"]) {
   await page.goto(base+"/"+path,{waitUntil:'networkidle'});
   assert.equal(await page.locator('img[src="/icon.png"]').evaluate(n=>n.naturalWidth),144);
   await page.locator('img[src="/icon.png"]').screenshot({path:out+path+'.png'});
   console.log(path,'signature OK');
 }
 console.log('failed image requests',failures);
 assert.equal(failures.length,0);
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
