const {chromium}=require('@playwright/test');
const assert=require("node:assert/strict");
(async()=>{
 const browser=await chromium.launch({channel:'chrome'});
 const page=await browser.newPage({viewport:{width:390,height:844}});
 const dir='../eval/verification/2026-12-18/song-admin/';
 try {
  page.on("response",r=>{ if(r.request().resourceType()==="image" && !r.url().includes("127.0.0.1"))console.log("image",new URL(r.url()).hostname, r.status()) });
  page.on("requestfailed",r=>{if(r.resourceType()==="image")console.log("image", new URL(r.url()).hostname,r.failure()?.errorText)});
  for(const path of ["songs","admin",""]) {
    const r=await page.goto('http://127.0.0.1:3000/'+path,{waitUntil:"domcontentloaded"});
    console.log(r.status(),path||'home');
    if(path==='songs'){
      await page.getByRole('button',{name:'随机点歌'}).waitFor({timeout:5000});
      await page.waitForLoadState('networkidle',{timeout:11000}).catch(()=>{});
      console.log("covers loaded",await page.locator(".cover img").evaluateAll(list=>list.map(img=>img.naturalWidth)));
      assert.equal(await page.locator('li.song').count(),8);
    }
    if(path==='admin') await page.getByLabel('账号',{exact:true}).waitFor({timeout:5000});
    if(!path) {
      await page.getByRole("link",{name:"关于我"}).waitFor();
      assert.equal(await page.locator('header nav a').count(),3);
    }
    await page.screenshot({path:dir+'local-'+(path||'home')+'.png',fullPage:true,timeout:12000});
  }
 }finally{await browser.close()}
})().catch(e=>{console.log(e.message);process.exitCode=1})
