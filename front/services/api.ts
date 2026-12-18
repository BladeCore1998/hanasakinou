import useSWR from "swr";
import { z } from "zod";

const text = z.string().min(1);
const catalog = z.object({
  songs: z.array(z.object({
    id: text, title: text, artist: text, language: text,
    position: z.number().int(), pinned: z.boolean(), published: z.boolean(), cover_hash: text.nullable(),
    cover: z.number().int().min(1).max(4), demo: z.boolean(), release_id: z.string().nullable().default(null),
  })),
});
export type Song = z.infer<typeof catalog>["songs"][number];
const viewer = z.object({
  username: text.nullable(), email: text.nullable(), admin: z.boolean(), favorites: z.array(text),
});

class ApiError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

async function request<T>(path: string, schema: z.ZodType<T>, method = "GET", data?: object, user?: string) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), path.startsWith("admin/songs") ? 30000 :
    path === "auth/email-code" ? 20000 : 6000);
  try {
    const response = await fetch("/api/v1/" + path, {
      method, cache: "no-store", signal: controller.signal, credentials: "same-origin",
      headers: {
        "X-Hana-Client": "web", "Content-Type": "application/json",
        ...(user && { "X-Hana-Account": user }),
      },
      body: data ? JSON.stringify(data) : undefined,
    });
    const payload = await response.json().catch(() => null);
    if (!response.ok) {
      const detail = response.status < 500 && typeof payload?.detail === "string" ? payload.detail :
        response.status === 413 ? "请求过大，请检查文件大小或服务器上传限制" : "服务暂不可用";
      throw new ApiError(response.status, detail);
    }
    const result = schema.safeParse(payload);
    if (!result.success) throw new ApiError(502, "数据格式异常");
    return result.data;
  } catch (error) {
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
export const exportSongs = (username: string, template = false) =>
  request("admin/songs/export?template=" + template, z.object({content:text}), "GET", undefined, username);
export const importSongs = (username: string, content: string, preview: boolean, overwrite = false) =>
  request("admin/songs/import", z.object({created:z.number(), updated:z.number(), published:z.number()}),
    "POST", {content, preview, overwrite}, username);
export function useViewer() {
  return useSWR("me", () => request("me", viewer), readOptions);
}
export const signIn = (username: string, password: string) =>
  request("login", viewer, "POST", { username, password });
export const signOut = () => request("logout", viewer, "POST");
export const saveFavorite = (username: string, id: string, selected: boolean) =>
  request("favorites/" + encodeURIComponent(id), viewer, selected ? "PUT" : "DELETE", undefined, username);
export const publishSong = (username: string, data: object) =>
  request("admin/songs", z.object({ created: z.literal(true) }), "POST", data, username);

export const editSong = (username: string, id: string, data: object) =>
  request("admin/songs/" + encodeURIComponent(id), z.object({ updated: z.literal(true) }), "PUT", data, username);
export const deleteSong = (username: string, id: string) =>
  request("admin/songs/" + encodeURIComponent(id), z.object({ deleted: z.literal(true) }), "DELETE", undefined, username);

export const findCovers = (username: string, title: string, artist: string) =>
  request("admin/covers?" + new URLSearchParams({ title, artist }),
    z.array(z.object({ id: text, album: text, year: z.string() })), "GET", undefined, username);

const users = z.object({
  users: z.array(z.object({ id: z.number(), username: text, email: text.nullable(), admin: z.boolean() })),
  total: z.number(),
});
export function useUsers(username: string, page: number, q: string) {
  const params = new URLSearchParams({page: String(page), q});
  return useSWR(["users",username,page,q], () => request("admin/users?" + params, users, "GET", undefined, username),
    {...readOptions, shouldRetryOnError:false});
}
export const setRole = (username: string, id: number, admin: boolean) =>
  request("admin/users/" + id + "/role", z.object({updated:z.literal(true)}), "PUT", {admin}, username);

export const sendCode = (email: string, purpose: "register" | "reset") =>
  request("auth/email-code", z.object({ sent: z.literal(true), preview: z.boolean() }), "POST", { email, purpose });
export const register = (email: string, code: string, password: string) =>
  request("auth/register", viewer, "POST", { email, code, password });
export const resetPassword = (email: string, code: string, password: string) =>
  request("auth/reset-password", z.object({ reset: z.literal(true) }), "POST", { email, code, password });
export const startEncore = (username: string, nickname?: string) =>
  request("games/encore/start", z.object({
    sequence: z.array(z.number().int().min(1).max(3)).min(2), id: text, nickname: text, album: z.number(),
  }), "POST", { nickname }, username);

export type Recording = { id: string; moves: [number, number][]; ticks: number; checkpoint: boolean };
export const settleEncore = (username: string, recording: Recording) =>
  request("games/encore/settle", z.object({ score: z.number().nullable(), speed: z.number().nullable() }),
    "POST", recording, username);

const entry = z.object({
  name: text, tier: z.number(), rank: z.number(), value: z.number(), gap: z.number(),
});
const ranking = z.object({
  entries: z.array(entry), mine: entry.nullable(), nickname: text.nullable(), album: z.number(),
});
export function useRanking(kind: "score" | "speed", username?: string | null) {
  return useSWR(["encore", kind, username], () => request("games/encore/rankings?kind=" + kind, ranking), readOptions);
}
