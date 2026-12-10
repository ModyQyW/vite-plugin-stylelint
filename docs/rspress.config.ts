import path from "node:path";
import type { UserConfig } from "@rspress/core";
import { defineConfig } from "@rspress/core";

const siteOrigin = "https://vite-plugin-stylelint.modyqyw.top";

// `siteOrigin` turns the sitemap `<loc>`, the hreflang links and the llms.txt
// entries into absolute URLs; Rspress leaves all three relative without it.
//
// Rspress 2 writes no canonical link, so it goes here per route. Keep
// `description`, `og:description`, `og:title` and `og:type` out of this array:
// the Layout skips its own page-level tags for any name it finds here, and every
// page would inherit the site description.
const seoHead: NonNullable<UserConfig["head"]> = [
  (route) => [
    "link",
    { rel: "canonical", href: `${siteOrigin}${route.routePath}` },
  ],
  (route) => [
    "meta",
    { property: "og:url", content: `${siteOrigin}${route.routePath}` },
  ],
  ["meta", { property: "og:site_name", content: "vite-plugin-stylelint" }],
  ["meta", { property: "og:image", content: `${siteOrigin}/og-image.png` }],
  ["meta", { property: "og:image:width", content: "1200" }],
  ["meta", { property: "og:image:height", content: "630" }],
  [
    "meta",
    {
      property: "og:image:alt",
      content: "vite-plugin-stylelint — Stylelint inside your Vite dev server",
    },
  ],
  ["meta", { name: "twitter:card", content: "summary_large_image" }],
  ["meta", { name: "twitter:image", content: `${siteOrigin}/og-image.png` }],
];

export default defineConfig({
  lang: "en",
  title: "vite-plugin-stylelint",
  description:
    "Run Stylelint inside Vite with a browser overlay, worker linting and auto-fix. Supports Vite 8 and Stylelint 18.",
  siteOrigin,
  icon: "/vite-plugin-stylelint.svg",
  logo: "/vite-plugin-stylelint.svg",
  logoText: "vite-plugin-stylelint",
  locales: [
    {
      lang: "en",
      label: "English",
      title: "vite-plugin-stylelint",
      description:
        "Run Stylelint inside Vite with a browser overlay, worker linting and auto-fix. Supports Vite 8 and Stylelint 18.",
    },
    {
      lang: "zh",
      label: "简体中文",
      title: "vite-plugin-stylelint",
      description:
        "在 Vite 里跑 Stylelint，带浏览器浮层、worker 和自动修复。支持 Vite 8 和 Stylelint 18。",
    },
  ],
  globalStyles: path.join(import.meta.dirname, "theme/index.css"),
  head: seoHead,
  themeConfig: {
    socialLinks: [
      {
        icon: "github",
        mode: "link",
        content: "https://github.com/ModyQyW/vite-plugin-stylelint",
      },
    ],
    editLink: {
      docRepoBaseUrl:
        "https://github.com/ModyQyW/vite-plugin-stylelint/tree/main/docs/docs",
    },
    lastUpdated: true,
    llmsUI: true,
  },
});
