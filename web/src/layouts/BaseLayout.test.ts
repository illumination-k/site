import fs from "node:fs";
import path from "node:path";

import { describe, expect, test } from "vitest";

const source = fs.readFileSync(
  path.resolve(__dirname, "BaseLayout.astro"),
  "utf-8",
);

describe("BaseLayout", () => {
  test("contains production GA tracking ID G-5X44HTLX5D", () => {
    expect(source).toContain("G-5X44HTLX5D");
    expect(source).toContain("googletagmanager.com/gtag/js");
  });

  test("loads GA and AdSense only on the canonical host, not on previews", () => {
    expect(source).toContain("location.hostname === CANONICAL_HOSTNAME");
    expect(source).toContain("pagead2.googlesyndication.com");
    // Neither loader may be a static <script src>, or previews would load it.
    expect(source).not.toMatch(
      /src=\{`https:\/\/(www\.googletagmanager|pagead2)/,
    );
    // Off the canonical host, ad slots fall back to placeholder frames.
    expect(source).toContain('setAttribute("data-ad-placeholder"');
  });

  test("derives html lang from the route locale", () => {
    // A hardcoded lang makes every locale claim the same language, which also
    // collapses every page into a single Pagefind language index.
    expect(source).toContain("<html lang={locale}");
    expect(source).not.toMatch(/<html lang="[a-z]{2}"/);
  });
});
