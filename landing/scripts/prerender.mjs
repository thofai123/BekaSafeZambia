// Turns the built site into one static HTML file per page.
// Runs after `vite build` (browser files) and `vite build --ssr` (renderer).
//
//   /          -> dist/client/index.html
//   /terms     -> dist/client/terms/index.html
//   /404       -> dist/client/404.html

import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const clientDir = join(root, "dist", "client");
const serverDir = join(root, "dist", "server");

const template = readFileSync(join(clientDir, "index.html"), "utf8");
const { render, routes } = await import(pathToFileURL(join(serverDir, "entry-server.js")).href);

for (const route of routes) {
  const { html, head } = render(route);
  const page = template
    .replace("<!--app-head-->", head)
    .replace('data-path=""', `data-path="${route}"`)
    .replace("<!--app-html-->", html);

  const file =
    route === "/"
      ? "index.html"
      : route === "/404"
        ? "404.html"
        : join(route.slice(1), "index.html");
  mkdirSync(dirname(join(clientDir, file)), { recursive: true });
  writeFileSync(join(clientDir, file), page);
  console.log(`prerendered ${route.padEnd(10)} -> dist/client/${file}`);
}

// The renderer is only needed during the build; the server serves dist/client alone.
rmSync(serverDir, { recursive: true, force: true });
