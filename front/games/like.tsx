import Link from "next/link";
import { useState } from "react";
import { Heart } from "lucide-react";
import { useSWRConfig } from "swr";
import { setGameLike, type Game } from "@/services/games";

export function GameLike({game,user,login}:{
  game:Game;user?:string|null;login?:()=>void;
}) {
  const {mutate} = useSWRConfig();
  const [pending,setPending] = useState(false);
  const [error,setError] = useState("");
  const [saved,setSaved] = useState<{source:Game;liked:boolean;like_count:number}>();
  const {liked,like_count} = saved?.source === game ? saved : game;
  const action = !user ? "登录后点赞" : liked ? "取消点赞" : "点赞";
  const label = action+"，已有 "+like_count+" 个赞";
  const content = <><Heart aria-hidden fill={user && liked ? "currentColor" : "none"}/>
    <span>{like_count.toLocaleString("zh-CN")}</span></>;

  async function toggle() {
    if (!user) return login?.();
    if (pending) return;
    setPending(true);
    setError("");
    try {
      const result = await setGameLike(game,user,!liked);
      setSaved({source:game,...result});
      // Recheck popularity order without reloading a running game.
      void mutate(key=>Array.isArray(key) && key[0]==="games");
    } catch (err) {
      setError(err instanceof Error ? err.message : "点赞失败，请重试");
    } finally {
      setPending(false);
    }
  }

  if (!user && !login) return <Link href="/account" className="gh-like" aria-label={label} title={action}>{content}</Link>;
  return <>
    <button type="button" className="gh-like" title={action} aria-label={label}
      aria-pressed={!!user && liked} disabled={pending} onClick={toggle}>{content}</button>
    {error && <span className="gh-like-error" role="alert">{error}</span>}
  </>;
}
