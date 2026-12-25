// Builds the site and one function in Vercel's own output format, so what is deployed
// is exactly what was tested: no guessing about which files a function needs.
import { cpSync, existsSync, mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { build as bundle } from "esbuild";
import { build as site } from "vite";

const out = ".vercel/output", fn = `${out}/functions/api.func`;
rmSync(out, { recursive: true, force: true });
await site();
mkdirSync(fn, { recursive: true });
cpSync("dist", `${out}/static`, { recursive: true });
await bundle({ entryPoints: ["server/handler.ts"], outfile: `${fn}/index.mjs`, bundle: true, platform: "node", format: "esm", target: "node24", external: ["onnxruntime-node"], minifySyntax: true,
  banner: { js: 'import { createRequire } from "node:module"; const require = createRequire(import.meta.url);' } });
cpSync("index", `${fn}/index`, { recursive: true });
cpSync("model", `${fn}/model`, { recursive: true });
// onnxruntime ships every platform; a function needs one, without the GPU parts
for (const p of ["onnxruntime-node", "onnxruntime-common"]) cpSync(`node_modules/${p}`, `${fn}/node_modules/${p}`, { recursive: true, filter: (f) => !/\/(darwin|win32|arm64)(\/|$)|providers_|\.map$|\/script(\/|$)|\/lib\/.*\.ts$/.test(f) });
writeFileSync(`${fn}/package.json`, '{"type":"module"}');
writeFileSync(`${fn}/.vc-config.json`, JSON.stringify({ runtime: "nodejs24.x", handler: "index.mjs", launcherType: "Nodejs", shouldAddHelpers: false, maxDuration: 60, memory: 2048 }));
writeFileSync(`${out}/config.json`, JSON.stringify({ version: 3, routes: [
  { src: "/assets/(.*)", headers: { "cache-control": "public, max-age=31536000, immutable" }, continue: true },
  { src: "/(.*)", headers: { "x-content-type-options": "nosniff", "referrer-policy": "strict-origin-when-cross-origin", "content-security-policy": "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; frame-ancestors 'none'" }, continue: true },
  { src: "/api/(.*)", dest: "/api" }, { handle: "filesystem" }, { src: "/results", dest: "/index.html" },
] }));
const size = (d: string): number => readdirSync(d, { withFileTypes: true }).reduce((n, f) => n + (f.isDirectory() ? size(`${d}/${f.name}`) : statSync(`${d}/${f.name}`).size), 0);
if (!existsSync(`${fn}/node_modules/onnxruntime-node/bin`)) throw new Error("onnxruntime was not copied");
console.log(`function: ${Math.round(size(fn) / 1e6)} MB of the 250 allowed`);
