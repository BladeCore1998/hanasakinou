import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { includeIgnoreFile } from "@eslint/config-helpers";
import next from "eslint-config-next/core-web-vitals";
import typescript from "eslint-config-next/typescript";

const config = [...next, ...typescript];

// 每份 .gitignore 都以其所在目录为基准，单独构建 front 时可能没有仓库根目录。
for (const path of ["../.gitignore", "./.gitignore"]) {
  const file = fileURLToPath(new URL(path, import.meta.url));
  if (existsSync(file)) config.push(includeIgnoreFile(file, { gitignoreResolution: true }));
}

export default config;
