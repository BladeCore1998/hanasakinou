import { build } from "esbuild";
import { createRequire } from "node:module";
const require = createRequire(new URL("../../../../../front/package.json", import.meta.url));
const { chromium } = require("@playwright/test");
const browser = await chromium.launch({ channel: "chrome" });
const entries = {
  "phaser": `import { Game } from 'phaser';
    window.start = () => new Promise(resolve => {
      const game = new Game({ width:320,height:480,parent:"host",banner:false,audio:{noAudio:true},
        scene:{create(){ resolve(() => game.destroy(true)) }} });
    });`,
  "pixi.js": `import { Application } from 'pixi.js';
    window.start = async () => {
      const app = new Application();
      await app.init({width:320,height:480});
      document.querySelector('#host').appendChild(app.canvas);
      return () => app.destroy(true);
    };`,
  "excalibur": `import { Engine } from 'excalibur';
    window.start = async () => {
      const canvas = document.createElement("canvas");
      document.querySelector('#host').appendChild(canvas);
      const game = new Engine({width:320,height:480,canvasElement:canvas,suppressPlayButton:true});
      await game.start();
      return () => { game.dispose(); canvas.remove(); };
    };`,
};
console.log("Chrome", browser.version());
for (const [name, contents] of Object.entries(entries)) {
  const page = await browser.newPage({ viewport:{width:390,height:844}, hasTouch:true });
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  try {
    const bundle = await build({stdin:{contents,resolveDir:process.cwd()},target:"es2022",platform:"browser",bundle:true,minify:true,write:false});
    await page.route("http://127.0.0.1:4173/**", route => route.fulfill({
      contentType: "text/html", body: '<main id="host"></main>',
    }));
    await page.goto("http://127.0.0.1:4173/test");
    await page.addScriptTag({content:bundle.outputFiles[0].text});
    for (let run=1; run<=2; run++) {
      const result = await page.evaluate(async () => {
        const start = performance.now();
        const stop = await Promise.race([window.start(), new Promise((_,fail)=>setTimeout(()=>fail(Error('timeout')),6000))]);
        const elapsed = Math.round(performance.now()-start);
        const active = document.querySelectorAll('#host canvas').length;
        stop();
        await new Promise(done=>setTimeout(done,250));
        return { elapsed, active, remaining:document.querySelectorAll('#host canvas').length };
      });
      console.log(JSON.stringify({name,run,...result,errors}));
    }
  } catch (e) { console.log(name, e.message.slice(0,200), errors); }
  await page.close();
}
await browser.close();

