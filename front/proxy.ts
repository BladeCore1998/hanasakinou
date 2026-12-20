import { NextResponse, type NextRequest } from "next/server";

export function proxy(request: NextRequest) {
  const setting = process.env.MAINTENANCE;
  const maintenance = setting === "true" || (setting !== "false" && process.env.NODE_ENV === "production");
  if (maintenance) {
    return NextResponse.rewrite(new URL("/maintenance", request.url));
  }
}

// 只改写已发布的前台页面，让未知地址继续返回 404。
export const config = {
  matcher: ["/", "/songs", "/about", "/account", "/games", "/games/guide"],
};
