import "./styles.css";

import { createRoot, hydrateRoot } from "react-dom/client";

import { App } from "./App";

const root = document.getElementById("root")!;
// Built pages record which page they are, so the 404 page hydrates correctly at any URL.
const path = root.dataset.path || window.location.pathname;

if (root.hasChildNodes()) {
  hydrateRoot(root, <App path={path} />);
} else {
  // `npm run dev` serves the empty template, so render from scratch.
  createRoot(root).render(<App path={path} />);
}
