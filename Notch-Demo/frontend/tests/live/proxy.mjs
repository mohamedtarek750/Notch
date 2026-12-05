// Same-site reverse proxy for browser tests (D4): /api/ goes to Django, everything else to Next.
// The original Host header is kept, as a production proxy does, so Django's CSRF origin check passes.
import http from "node:http";
import net from "node:net";

const port = Number(process.env.PROXY_PORT);
const web = { host: "127.0.0.1", port: Number(process.env.PROXY_WEB_PORT) };
const api = { host: "127.0.0.1", port: Number(process.env.PROXY_API_PORT) };
const target = url => (url.startsWith("/api/") ? api : web);

http.createServer((req, res) => {
  const upstream = http.request({ ...target(req.url ?? ""), method: req.method, path: req.url, headers: req.headers }, response => {
    res.writeHead(response.statusCode ?? 502, response.headers);
    response.pipe(res);
  });
  upstream.on("error", () => { res.writeHead(502); res.end("Bad gateway"); });
  req.pipe(upstream);
}).on("upgrade", (req, socket, head) => {
  const upstream = net.connect(target(req.url ?? ""), () => {
    upstream.write(`${req.method} ${req.url} HTTP/1.1\r\n${Object.entries(req.headers).map(([k, v]) => `${k}: ${v}`).join("\r\n")}\r\n\r\n`);
    upstream.write(head);
    socket.pipe(upstream).pipe(socket);
  });
  upstream.on("error", () => socket.destroy());
  socket.on("error", () => upstream.destroy());
}).listen(port, "127.0.0.1");
