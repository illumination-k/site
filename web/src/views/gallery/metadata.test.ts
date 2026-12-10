import { describe, expect, it } from "vitest";

import { GALLERY_ENTRIES, findGalleryEntry } from "@/features/gallery/entries";
import { locales } from "@/lib/i18n";

import {
  generateGalleryEntryMetadata,
  generateGalleryIndexMetadata,
} from "./metadata";

const BASE = "https://illumination-k.dev";

describe("gallery metadata", () => {
  it("canonicalises the index page to the rendered locale", async () => {
    const meta = await generateGalleryIndexMetadata("en");
    expect(meta.alternates?.canonical).toBe(`${BASE}/en/gallery`);
    expect(Object.keys(meta.alternates?.languages ?? {})).toEqual([
      ...locales,
      "x-default",
    ]);
  });

  it("canonicalises an entry to its content locale only", () => {
    const meta = generateGalleryEntryMetadata(findGalleryEntry("kv-cache"));
    expect(meta.alternates?.canonical).toBe(`${BASE}/ja/gallery/kv-cache`);
    expect(meta.alternates?.languages).toEqual({
      ja: `${BASE}/ja/gallery/kv-cache`,
      "x-default": `${BASE}/ja/gallery/kv-cache`,
    });
    expect(meta.openGraph?.type).toBe("article");
    expect(meta.title).toBe("KV キャッシュ");
  });

  it("has unique slugs and translated titles for every locale", () => {
    const slugs = GALLERY_ENTRIES.map((e) => e.slug);
    expect(new Set(slugs).size).toBe(slugs.length);
    for (const entry of GALLERY_ENTRIES) {
      for (const locale of locales) {
        expect(entry.title[locale]).toBeTruthy();
        expect(entry.summary[locale]).toBeTruthy();
      }
    }
  });

  it("throws on an unknown slug", () => {
    expect(() => findGalleryEntry("nope")).toThrow();
  });
});
