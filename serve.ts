// Runs the built output locally, the way Vercel would.  node serve.ts [PORT]
import { existsSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import { extname } from "node:path";
const root = new URL(".vercel/output/", import.meta.url).pathname, { default: handler } = await import(`${root}functions/api.func/index.mjs`);
const types: Record<string, string> = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".woff2": "font/woff2" };
createServer((req, res) => {
  const path = new URL(req.url!, "http://x").pathname;
  if (path.startsWith("/api/")) return handler(req, res);
  const f = `${root}static${path === "/" || path === "/results" ? "/index.html" : path}`;
  if (path.includes("..") || !existsSync(f)) return res.writeHead(404).end();
  res.writeHead(200, { "content-type": types[extname(f)] ?? "application/octet-stream" }).end(readFileSync(f));
}).listen(Number(process.argv[2] ?? 8787), () => console.log("http://localhost:" + (process.argv[2] ?? 8787)));
