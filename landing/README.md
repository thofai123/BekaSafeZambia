# BEKA public website

The public information and legal pages for safe4all.online. It is a React site built with Vite and Tailwind. Every page is prerendered to static HTML at build time, so search engines and slow phones get the full page without waiting for JavaScript.

- Pages are listed in `src/site.tsx` (path, title, meta tags, component). Add a page there and it is prerendered automatically.
- The home page is `src/pages/Home.tsx`. Legal text is in `src/lib/legal-content.ts`; operator and contact details are in `src/lib/legal-config.ts`.

Requires Node.js 20.19 or newer.

## Develop

From the project root run `npm --prefix landing ci`, then `npm run dev:landing`. Open http://localhost:3000.

## Build

`npm --prefix landing run build` runs three steps:

1. `vite build` writes the browser files to `dist/client`.
2. `vite build --ssr src/entry-server.tsx` writes a temporary renderer to `dist/server`.
3. `scripts/prerender.mjs` renders every page into `dist/client` (`index.html`, `terms/index.html`, ..., `404.html`) and deletes `dist/server`.

## Run in production

`serve.mjs` serves `dist/client` using only Node's built-in modules, so the server needs no `npm install` for the website. Copy `dist/` and `serve.mjs`, then run:

```sh
PORT=3600 HOST=127.0.0.1 node serve.mjs
```

The defaults are `PORT=3000` and `HOST=0.0.0.0`. Unknown paths return `404.html` with status 404. Hashed files in `/assets/` are cached for a year; pages are always revalidated. Place it behind your HTTPS reverse proxy.
