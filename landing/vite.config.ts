import { defineConfig } from "vite";
import tailwindcss from "@tailwindcss/vite";
import viteReact from "@vitejs/plugin-react";

// Static site build. `npm run build` runs three steps:
//   1. vite build                    -> browser files in dist/client
//   2. vite build --ssr ...          -> temporary renderer in dist/server
//   3. node scripts/prerender.mjs    -> one HTML file per page, removes dist/server
export default defineConfig({
  server: {
    port: 3000,
    host: true,
  },
  plugins: [tailwindcss(), viteReact()],
  build: {
    outDir: "dist/client",
    emptyOutDir: true,
  },
});
