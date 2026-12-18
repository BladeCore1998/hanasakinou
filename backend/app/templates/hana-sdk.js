/* Hana Game SDK v1. Load from ./hana-sdk.js inside a hosted game. */
(() => {
  const host = document.referrer ? new URL(document.referrer).origin : null;
  const pending = new Map();
  let sequence = 0;
  window.addEventListener("message", event => {
    const msg = event.data;
    if (event.source !== parent || event.origin !== host || msg?.channel !== "hana:reply:1") return;
    const call = pending.get(msg.id);
    if (!call) return;
    clearTimeout(call.timer);
    pending.delete(msg.id);
    if (msg.error) call.reject(new Error(msg.error));
    else call.resolve(msg.result);
  });
  function call(method, payload = {}) {
    return new Promise((resolve, reject) => {
      if (!host || parent === window) return reject(new Error("请从小游戏大厅打开作品"));
      const id = ++sequence;
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error("游戏平台响应超时"));
      }, 65_000); // 官网接口等待 60 秒，另留 5 秒传递结果。
      pending.set(id, { resolve, reject, timer });
      parent.postMessage({ channel: "hana:game:1", id, method, payload }, host);
    });
  }
  window.HanaGame = Object.freeze({
    session: () => call("session"),
    login: () => call("login"),
    rankings: (kind = "score") => call("rankings", {kind}),
    submitScore: (value, kind = "score", nickname) => call("score", {value, kind, nickname}),
    start: nickname => call("start", {nickname}),
    settle: recording => call("settle", recording),
    saveLocal: (key, value, guest) => call("saveLocal", {key, value, guest}),
  });
})();
