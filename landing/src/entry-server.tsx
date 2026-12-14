import { renderToString } from "react-dom/server";

import { App } from "./App";
import { headFor, NOT_FOUND_PATH, pages } from "./site";

// Used only at build time by scripts/prerender.mjs. Nothing here runs on the server.

export const routes = [...pages.map((p) => p.path), NOT_FOUND_PATH];

export function render(path: string) {
  return { html: renderToString(<App path={path} />), head: headFor(path) };
}
