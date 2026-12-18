// config is supplied by the same server that serves published builds.
self.addEventListener("fetch", event => {
  event.respondWith(serve(event.request));
});

function reportErrors() {
  const host = new URL(document.referrer).origin;
  const report = message => parent.postMessage({gameError:String(message).slice(0, 240)}, host);
  addEventListener("error", event => {
    if (event.message) report(event.message + (event.lineno ? " (行 " + event.lineno + ")" : ""));
  });
  addEventListener("unhandledrejection", event => report(event.reason?.message ?? event.reason));
  addEventListener("securitypolicyviolation", event => report("资源被限制 " + event.blockedURI));
  document.currentScript.remove();
}

// Instrument only the navigation response. Preserve the doctype and the original upload.
async function withDiagnostics(blob) {
  const start = new TextDecoder("utf-8", {ignoreBOM:true}).decode(await blob.slice(0, 4096).arrayBuffer());
  const prefix = start.match(/^(?:\s|<!--[\s\S]*?-->|<!doctype[^>]*>|<html\b[^>]*>|<head\b[^>]*>)*/i)[0];
  const offset = new TextEncoder().encode(prefix).length;
  const script = "<script>(" + reportErrors.toString().replace(/\n/g, " ") + ")()</script>";
  return new Blob([blob.slice(0, offset), script, blob.slice(offset)]);
}

async function serve(request) {
  const url = new URL(request.url);
  const prefix = "/play/local/";
  const missing = () => new Response(null, {status:404});
  if (url.origin !== self.location.origin || !url.pathname.startsWith(prefix) ||
      !["GET", "HEAD"].includes(request.method)) return missing();
  const path = decodeURIComponent(url.pathname.slice(prefix.length));
  const type = config.types[path.split(".").pop().toLowerCase()];
  let body;
  if (path === "hana-sdk.js") {
    body = config.sdk;
  } else {
    const windows = await clients.matchAll({type:"window", includeUncontrolled:true});
    const setup = windows.find(client => client.url === self.location.origin + "/play/setup.html");
    if (!setup) return missing();
    const {port1, port2} = new MessageChannel();
    body = await new Promise(resolve => {
      const timer = setTimeout(resolve, 5000);
      port1.onmessage = event => {
        clearTimeout(timer);
        resolve(event.data);
      };
      setup.postMessage(path, [port2]);
    });
    port1.close();
  }
  if (!body || typeof type !== "string") return missing();
  if (type === "text/html" && request.mode === "navigate") body = await withDiagnostics(body);
  return new Response(request.method === "HEAD" ? null : body, {
    headers: {...config.headers, "Content-Type":type.startsWith("text/") ? type+"; charset=utf-8" : type}
  });
}
