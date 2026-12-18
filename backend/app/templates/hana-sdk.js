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
      }, 65_000); // 官网接口等待 60 秒，另留 5 秒传递结果。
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
    loadProgress: () => call("loadProgress"),
    saveProgress: value => call("saveProgress", {value}),
    rankings: (kind = "score") => call("rankings", {kind}),
    submitScore: (value, kind = "score", nickname) => call("score", {value, kind, nickname}),
    start: nickname => call("start", {nickname}),
    settle: recording => call("settle", recording),
    saveLocal: (key, value, guest) => call("saveLocal", {key, value, guest}),
  });
})();
