import type { APIRoute } from "astro";

import sitemap, { renderSitemapXml } from "@/lib/sitemap";

export const GET: APIRoute = async () =>
  new Response(renderSitemapXml(await sitemap()), {
    headers: { "Content-Type": "application/xml" },
  });
