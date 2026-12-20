/* Hana Game SDK v1. Load from ./hana-sdk.js inside a hosted game. */
(() => {
  const host = document.referrer ? new URL(document.referrer).origin : null;
  let sequence = 0;
  function call(method, payload = {}) {
    return new Promise((resolve, reject) => {
      if (!host || parent === window) return reject(new Error("请从小游戏大厅打开作品"));
      const {port1, port2} = new MessageChannel();
      const timer = setTimeout(() => {
        port1.close();
        reject(new Error("游戏平台响应超时"));
      }, method === "getProfile" ? 95_000 : 65_000); // 资料授权另留 30 秒供玩家选择。
      port1.onmessage = ({data}) => {
        clearTimeout(timer);
        port1.close();
        if (data.error) reject(new Error(data.error));
        else resolve(data.result);
      };
      parent.postMessage({ channel: "hana:game:1", id: ++sequence, method, payload }, host, [port2]);
    });
  }
  window.HanaGame = Object.freeze({
    session: () => call("session"),
    login: () => call("login"),
    getProfile: () => call("getProfile"),
    loadProgress: () => call("loadProgress"),
    saveProgress: value => call("saveProgress", {value}),
    loadCloud: () => call("loadCloud"),
    saveCloud: value => call("saveCloud", {value}),
    stats: () => call("stats"),
    addStat: (key, value = 1) => call("addStat", {key, value}),
    playTime: () => call("playTime"),
    achievements: () => call("achievements"),
    setAchievementProgress: (id, progress, title, description = "") =>
      call("setAchievementProgress", {id, progress, title, description}),
    unlockAchievement: (id, title, description = "") => call("unlockAchievement", {id, title, description}),
    rankings: (kind = "score", options) => call("rankings", {kind, avatars: options?.avatars === true}),
    submitScore: (value, kind = "score", nickname) => call("score", {value, kind, nickname}),
  });
})();
