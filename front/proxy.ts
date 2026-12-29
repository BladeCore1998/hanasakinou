import { NextResponse, type NextRequest } from "next/server";

export function proxy(request: NextRequest) {
  const setting = process.env.MAINTENANCE;
  const maintenance = setting === "true" || (setting !== "false" && process.env.NODE_ENV === "production");
  if (maintenance) {
    return NextResponse.rewrite(new URL("/maintenance", request.url));
  }

  // 访客在页脚选过版本就按选择显示，没选过的按 SKIN，默认新版。旧版页面在 app/classic，地址栏不变。
  const url = request.nextUrl.clone();
  if (url.pathname.startsWith("/classic")) return; // 已经是旧版页面
  if ((request.cookies.get("skin")?.value ?? process.env.SKIN) === "classic") {
    url.pathname = "/classic" + (url.pathname === "/" ? "" : url.pathname);
    return NextResponse.rewrite(url);
  }
}

// 只改写已发布的前台页面，让未知地址继续返回 404。
export const config = {
  matcher: ["/", "/songs", "/about", "/account", "/games", "/games/guide", "/classic/:path*"],
};
