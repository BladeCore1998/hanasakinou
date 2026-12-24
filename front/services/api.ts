import useSWR from "swr";
import { z } from "zod";

const API_TIMEOUT_MS = 60_000;

const text = z.string().min(1);
const catalog = z.object({
  songs: z.array(z.object({
    id: text, title: text, artist: text, language: text,
    position: z.number().int(), pinned: z.boolean(), published: z.boolean(), cover_hash: text.nullable(),
    cover: z.number().int().min(1).max(4), demo: z.boolean(), release_id: z.string().nullable().default(null),
  })),
});
export type Song = z.infer<typeof catalog>["songs"][number];
const profile = z.object({
  username: text, email: text.nullable(), admin: z.boolean(), nickname: text, avatar_url: text.nullable(),
});
const viewer = profile.extend({
  username: text.nullable(), nickname: text.nullable(),
});

class ApiError extends Error {
  constructor(public status: number, message: string, public fallback?: unknown) { super(message); }
}

export async function request<T>(path: string, schema: z.ZodType<T>, method = "GET", data?: object, user?: string, keepalive = false) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), API_TIMEOUT_MS);
  try {
    const response = await fetch("/api/v1/" + path, {
      method, keepalive, cache: "no-store", signal: controller.signal, credentials: "same-origin",
      headers: {
        "X-Hana-Client": "web", "Content-Type": "application/json",
        ...(user && { "X-Hana-Account": user }),
      },
      body: data ? JSON.stringify(data) : undefined,
    });
    const payload = await response.json().catch(() => null);
    controller.signal.throwIfAborted();
    if (!response.ok) {
      const detail = response.status < 500 && typeof payload?.detail === "string" ? payload.detail :
        response.status === 413 ? "请求过大，请检查文件大小或服务器上传限制" : "服务暂不可用";
      throw new ApiError(response.status, detail, payload?.fallback);
    }
    const result = schema.safeParse(payload);
    if (!result.success) throw new ApiError(502, "数据格式异常");
    return result.data;
  } catch (error) {
    if (controller.signal.aborted) {
      throw new ApiError(408, method === "GET" ? "请求超时，请重试" : "请求超时，请先确认操作结果再重试");
    }
    if (error instanceof ApiError) throw error;
    throw new ApiError(503, "无法连接服务，请稍后重试");
  } finally {
    clearTimeout(timeout);
  }
}

// 自动重试仅用于读取，写入由用户确认，避免重复发布。
const readOptions = {
  errorRetryCount: 2, errorRetryInterval: 2000,
  shouldRetryOnError: (error: ApiError) => error.status >= 500,
};
export function useCatalog() {
  return useSWR("catalog", () => request("catalog", catalog), {...readOptions, refreshInterval: 60000});
}
export function useManagedSongs(username: string) {
  return useSWR(["admin/songs",username], () => request("admin/songs", catalog, "GET", undefined, username),
    {...readOptions, shouldRetryOnError:false});
}
export const changeSong = (username: string, id: string, data: Partial<Pick<Song,"pinned"|"published">>) =>
  request("admin/songs/" + encodeURIComponent(id), z.object({updated:z.literal(true)}), "PATCH", data, username);
export const moveSong = (username: string, song: Song, target: Song) =>
  request("admin/songs/" + encodeURIComponent(song.id) + "/move", z.object({updated:z.literal(true)}),
    "POST", {target_id:target.id, pinned:song.pinned}, username);
export const exportSongs = (username: string, template = false) =>
  request("admin/songs/export?template=" + template, z.object({content:text}), "GET", undefined, username);
export const importSongs = (username: string, content: string, preview: boolean, overwrite = false) =>
  request("admin/songs/import", z.object({created:z.number(), updated:z.number(), published:z.number()}),
    "POST", {content, preview, overwrite}, username);
export function useViewer() {
  return useSWR("me", () => request("me", viewer), readOptions);
}
export const recordVisit = () => request("visits", z.object({recorded:z.literal(true)}), "POST");
const visitCount = z.number().int().nonnegative();
const analytics = z.object({
  visits: visitCount, period_visits: visitCount, undated_visits: visitCount,
  daily: z.array(z.object({ date: text, visits: visitCount.nullable() })).min(1),
});
export type VisitPeriod = "7d" | "30d" | "all";
export function useAnalytics(username: string, period: VisitPeriod) {
  return useSWR(["admin/analytics", username, period], () => request("admin/analytics?period="+period, analytics, "GET", undefined, username),
    {shouldRetryOnError:false, dedupingInterval:0, refreshInterval:60_000});
}
export const saveProfile = (username: string, nickname: string, avatar?: string | null) =>
  request("me", viewer, "PATCH", { nickname, avatar }, username);
export const changePassword = (username: string, current: string, next: string) =>
  request("auth/change-password", z.object({ updated: z.literal(true) }), "POST",
    { current_password: current, new_password: next }, username);
export const signIn = (username: string, password: string) =>
  request("login", viewer, "POST", { username, password });
export const signOut = () => request("logout", viewer, "POST");
export const publishSong = (username: string, data: object) =>
  request("admin/songs", z.object({ created: z.literal(true) }), "POST", data, username);

export const editSong = (username: string, original: Song, data: object) =>
  request("admin/songs/" + encodeURIComponent(original.id), z.object({ updated: z.literal(true) }),
    "PUT", {...data, id:original.id, original}, username);
export const deleteSong = (username: string, id: string) =>
  request("admin/songs/" + encodeURIComponent(id), z.object({ deleted: z.literal(true) }), "DELETE", undefined, username);

const coverProvider = z.enum(["qq", "netease", "deezer"]);
export type CoverSource = z.infer<typeof coverProvider> | "all";
export const findCovers = (username: string, title: string, source: CoverSource) =>
  request("admin/covers?" + new URLSearchParams({ title, source }),
    z.array(z.object({
      id: text, title: text, artist: z.string(), album: text, year: z.string(), image: text, source: coverProvider,
    })), "GET", undefined, username);

const users = z.object({
  users: z.array(profile.extend({ id: z.number(), disabled: z.boolean() })),
  total: z.number(),
});
export type ManagedUser = z.infer<typeof users>["users"][number];
export function useUsers(username: string, page: number, q: string) {
  const params = new URLSearchParams({page: String(page), q});
  return useSWR(["users",username,page,q], () => request("admin/users?" + params, users, "GET", undefined, username),
    {...readOptions, shouldRetryOnError:false});
}
export const setRole = (username: string, id: number, admin: boolean) =>
  request("admin/users/" + id + "/role", z.object({updated:z.literal(true)}), "PUT", {admin}, username);
export const setDisabled = (username: string, id: number, disabled: boolean) =>
  request("admin/users/" + id + "/status", z.object({updated:z.literal(true)}), "PUT", {disabled}, username);
export const moderateProfile = (username: string, id: number, nickname: string, reset: boolean) =>
  request("admin/users/" + id + "/profile", z.object({updated:z.literal(true)}), "PATCH",
    {nickname, reset_avatar: reset}, username);

const registrationFallback = z.object({
  username: z.string().regex(/^fan_[0-9a-f]{20}$/),
  code: z.string().regex(/^[0-9]{4}$/),
});
export async function sendCode(email: string, purpose: "register" | "reset" | "bind", user?: string) {
  try {
    return await request("auth/email-code", z.object({ sent: z.literal(true), preview: z.boolean() }),
      "POST", { email, purpose }, user);
  } catch (err) {
    if (err instanceof ApiError && err.status === 503) {
      if (purpose === "register") {
        const fallback = registrationFallback.safeParse(err.fallback);
        if (fallback.success) return { sent: false as const, ...fallback.data };
      }
      if (purpose === "reset") {
        throw new Error("暂时无法发送验证码，请稍后重试。若还记得密码，可登录后在「我的账号」中修改。");
      }
    }
    throw err;
  }
}
export const register = (email: string, code: string, password: string, fallback_username?: string) =>
  request("auth/register", viewer, "POST", { email, code, password, fallback_username });
export const bindEmail = (username: string, email: string, code: string, password: string) =>
  request("auth/bind-email", viewer, "POST", { email, code, password }, username);
export const resetPassword = (email: string, code: string, password: string) =>
  request("auth/reset-password", z.object({ reset: z.literal(true) }), "POST", { email, code, password });
