import type { ComponentType } from "react";

import { LegalPage } from "./components/LegalPage";
import { cookies, privacy, terms } from "./lib/legal-content";
import { Home } from "./pages/Home";

// Every public page of the website. The build writes one static HTML file per
// entry (see scripts/prerender.mjs), so adding a page means adding it here.

type Tag = Record<string, string>;

export type Page = {
  path: string;
  title: string;
  meta?: Tag[];
  links?: Tag[];
  Component: ComponentType;
};

const SITE_TITLE = "BekaSafeZambia — GBV Emergency Response";

// Tags shared by every page. A page's own meta with the same name/property wins.
const ROOT_META: Tag[] = [
  {
    name: "description",
    content:
      "BekaSafeZambia is a secure, multilingual GBV emergency response platform connecting survivors to responders, shelters, and legal aid across Zambia.",
  },
  { name: "author", content: "BekaSafeZambia" },
  { property: "og:title", content: SITE_TITLE },
  {
    property: "og:description",
    content: "Secure, multilingual GBV emergency response across Zambia.",
  },
  { property: "og:type", content: "website" },
  { name: "twitter:card", content: "summary_large_image" },
  { name: "twitter:title", content: SITE_TITLE },
  {
    name: "twitter:description",
    content: "Secure, multilingual GBV emergency response across Zambia.",
  },
  { property: "og:image", content: "/app-preview.svg" },
  { name: "twitter:image", content: "/app-preview.svg" },
];

const ROOT_LINKS: Tag[] = [
  { rel: "icon", href: "/favicon.ico", sizes: "any" },
  { rel: "icon", type: "image/png", sizes: "32x32", href: "/favicon-32.png" },
  { rel: "icon", type: "image/png", sizes: "16x16", href: "/favicon-16.png" },
  { rel: "apple-touch-icon", sizes: "180x180", href: "/apple-touch-icon.png" },
  { rel: "preconnect", href: "https://fonts.googleapis.com" },
  { rel: "preconnect", href: "https://fonts.gstatic.com", crossorigin: "anonymous" },
  {
    rel: "stylesheet",
    href: "https://fonts.googleapis.com/css2?family=Poppins:wght@400;500;600;700;800;900&display=swap",
  },
];

export const pages: Page[] = [
  {
    path: "/",
    title: SITE_TITLE,
    meta: [{ property: "og:url", content: "/" }],
    links: [
      { rel: "canonical", href: "/" },
      {
        rel: "stylesheet",
        href: "https://fonts.googleapis.com/css2?family=Fredoka+One&family=Fredoka:wght@400;500;600;700&display=swap",
      },
    ],
    Component: Home,
  },
  {
    path: "/terms",
    title: "Terms of Service – BEKA",
    Component: () => <LegalPage title="Terms of Service" html={terms} />,
  },
  {
    path: "/privacy",
    title: "Privacy Policy – BEKA",
    Component: () => <LegalPage title="Privacy Policy" html={privacy} />,
  },
  {
    path: "/cookies",
    title: "Cookie Policy – BEKA",
    Component: () => <LegalPage title="Cookie Policy" html={cookies} />,
  },
];

export const NOT_FOUND_PATH = "/404";

export function findPage(path: string): Page | undefined {
  const clean = path.length > 1 ? path.replace(/\/+$/, "") : path;
  return pages.find((p) => p.path === clean);
}

const esc = (v: string) =>
  v.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

const tag = (name: string, attrs: Tag) =>
  `<${name} ${Object.entries(attrs)
    .map(([k, v]) => `${k}="${esc(v)}"`)
    .join(" ")}/>`;

const metaKey = (m: Tag) => m.name ?? m.property ?? "";

// The <head> tags for one page, written into its static HTML at build time.
export function headFor(path: string): string {
  const page = findPage(path);
  const own = page?.meta ?? [];
  const ownKeys = new Set(own.map(metaKey));
  const meta = [...ROOT_META.filter((m) => !ownKeys.has(metaKey(m))), ...own];
  const title = page?.title ?? `Page not found – ${SITE_TITLE}`;
  return [
    `<title>${esc(title)}</title>`,
    ...meta.map((m) => tag("meta", m)),
    ...[...ROOT_LINKS, ...(page?.links ?? [])].map((l) => tag("link", l)),
  ].join("\n    ");
}
