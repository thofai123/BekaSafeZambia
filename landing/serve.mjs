// Production web server for the public website (safe4all.online).
//
// Serves the prebuilt static files in dist/client. It uses only Node's
// built-in modules, so the server needs no `npm install` for the website:
// copy dist/ and this file, then run it.
//
//   PORT=3600 HOST=127.0.0.1 node serve.mjs      (defaults: 3000, 0.0.0.0)

import { createReadStream, existsSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { dirname, extname, join, normalize, sep } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "dist", "client");
const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || "0.0.0.0";

if (!existsSync(join(ROOT, "index.html"))) {
  console.error("Build output missing. Run `npm run build` first.");
  process.exit(1);
}

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".ico": "image/x-icon",
  ".txt": "text/plain; charset=utf-8",
  ".xml": "application/xml; charset=utf-8",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
};

const isFile = (p) => {
  try {
    return statSync(p).isFile();
  } catch {
    return false;
  }
};

// Map a URL path to a file inside ROOT, or null. Never leaves ROOT.
function resolveFile(urlPath) {
  let decoded;
  try {
    decoded = decodeURIComponent(urlPath);
  } catch {
    return null;
  }
  if (decoded.includes("\0")) return null;
  const full = normalize(join(ROOT, decoded));
  if (full !== ROOT && !full.startsWith(ROOT + sep)) return null;
  if (isFile(full)) return full;
  const index = join(full, "index.html");
  return isFile(index) ? index : null;
}

function send(req, res, file, status) {
  const ext = extname(file).toLowerCase();
  const headers = {
    "Content-Type": TYPES[ext] || "application/octet-stream",
    "Content-Length": statSync(file).size,
    "X-Content-Type-Options": "nosniff",
    // Hashed build assets never change; pages must always be re-checked.
    "Cache-Control": file.includes(`${sep}assets${sep}`)
      ? "public, max-age=31536000, immutable"
      : ext === ".html"
        ? "no-cache"
        : "public, max-age=3600",
  };
  res.writeHead(status, headers);
  if (req.method === "HEAD") return res.end();
  createReadStream(file)
    .on("error", () => res.destroy())
    .pipe(res);
}

const server = createServer((req, res) => {
  if (req.method !== "GET" && req.method !== "HEAD") {
    res.writeHead(405, { Allow: "GET, HEAD" }).end();
    return;
  }
  const urlPath = (req.url || "/").split("?")[0];
  const file = resolveFile(urlPath);
  if (file) return send(req, res, file, 200);
  send(req, res, join(ROOT, "404.html"), 404);
});

server.listen(PORT, HOST, () => {
  console.log(`BEKA website running at http://${HOST}:${PORT}`);
});
