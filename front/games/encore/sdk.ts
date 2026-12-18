import useSWR from "swr";

type Entry = {name:string;rank:number;value:number;gap:number;tier:number};
type Board = {entries:Entry[];mine:Entry|null;album:number;nickname:string|null};
export type Recording = {id:string;moves:[number,number][];ticks:number;checkpoint:boolean};
type Session = {loggedIn:boolean; unavailable:boolean; local:Record<string,number>};

declare const HanaGame: {
  session(): Promise<Session>;
  login(): Promise<void>;
  rankings(kind:string): Promise<Board>;
  start(nickname?:string): Promise<{id:string;sequence:number[];nickname:string;album:number}>;
  settle(recording:Recording): Promise<{score:number|null;speed:number|null}>;
  saveLocal(key:string,value:number,guest:boolean): Promise<void>;
};

const local: Record<string,number> = {};
export function useViewer() {
  return useSWR("session", async () => {
    const data = await HanaGame.session();
    if (data.unavailable) throw Error("账号服务暂不可用");
    Object.assign(local, data.local);
    return {username:data.loggedIn ? "player" : null};
  }, {shouldRetryOnError:false});
}
export function useRanking(kind:"score"|"speed", username?:string|null) {
  return useSWR([kind, username], () => HanaGame.rankings(kind));
}
export const startEncore = (_user:string,nickname?:string) => HanaGame.start(nickname);
export const settleEncore = (_user:string,data:Recording) => HanaGame.settle(data);
export const login = () => HanaGame.login();
export function localNumber(key:string) { return local[key] ?? 0; }
export function saveNumber(key:string,value:number) {
  if (local[key] === value) return;
  local[key] = value;
  void HanaGame.saveLocal(key.split(":").at(-1)!, value, key.startsWith("local:guest:")).catch(()=>{});
}
