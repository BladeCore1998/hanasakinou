import { build } from "esbuild";
import { gzipSync } from "node:zlib";
import { readFileSync } from "node:fs";

// 仅测量保留各自入口类的浏览器产物，不加载素材或实例化场景。
for (const [name, exported] of [["phaser", "Game"], ["pixi.js", "Application"], ["excalibur", "Engine"]]) {
  const { version } = JSON.parse(readFileSync("node_modules/" + name + "/package.json"));
  const result = await build({
    stdin: { contents: 'export { ' + exported + ' } from "' + name + '"', resolveDir: process.cwd() },
    format: "esm", target: "es2022", platform: "browser", bundle: true, minify: true, write: false,
  });
  const js = result.outputFiles[0].contents;
  console.log(JSON.stringify({ name, version, exported, bytes: js.length, gzip: gzipSync(js, {level:9}).length }));
}
