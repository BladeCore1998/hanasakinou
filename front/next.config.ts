import type { NextConfig } from "next";

const isolated = process.env.E2E === "1";
const config: NextConfig = {
  distDir: isolated ? ".next-e2e" : ".next",
  devIndicators: false,
  poweredByHeader: false,
  experimental: {proxyClientMaxBodySize: 101_000_000, proxyTimeout: 60_000},
  async redirects() {
    return [
      { source: "/schedule", destination: "/", permanent: false },
      { source: "/favorites", destination: "/songs", permanent: false },
    ];
  },
  async rewrites() {
    // 本机预览使用同源路径，容器部署由 Nginx 接管。
    const port = isolated ? 18001 : 8000;
    return [{ source: "/api/v1/:path*", destination: "http://127.0.0.1:" + port + "/api/v1/:path*" }];
  },
};

export default config;
