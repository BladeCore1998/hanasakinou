import { build } from "esbuild";
import { copyFile, mkdir, writeFile } from "node:fs/promises";

await mkdir(".encore", {recursive:true});
await build({
  entryPoints:["games/encore/entry.tsx"], bundle:true, outfile:".encore/game.js",
  external:["*.webp"], minify:true, jsx:"automatic", target:"es2020",
  define:{"process.env.NODE_ENV":'"production"'},
});
for (const file of ["ornaments.webp","cloud.webp","village.webp"]) {
  await copyFile("public/games/encore/" + file, ".encore/" + file);
}
await writeFile(".encore/index.html", `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>花咲浓的圣诞返场</title><link rel="stylesheet" href="game.css"></head>
<body><div id="root"></div><script src="hana-sdk.js"></script><script src="game.js"></script></body></html>`);
