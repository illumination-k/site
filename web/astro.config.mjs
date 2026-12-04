// @ts-check
import react from "@astrojs/react";
import { defineConfig } from "astro/config";

export default defineConfig({
  site: "https://illumination-k.dev",
  // Keep the same output layout the Next.js static export produced
  // (`/ja/techblog/1` -> `ja/techblog/1.html`) so Cloudflare Pages URLs,
  // Pagefind and the e2e setup do not change.
  outDir: "./out",
  trailingSlash: "never",
  build: {
    format: "file",
  },
  integrations: [react()],
});
