import { render } from "@testing-library/react";
import type { DumpPost, Lang } from "common";
import { describe, expect, it, vi } from "vitest";

import BlogService from "@/features/articles/service";

import PagerFactory, { PagerView } from "./pagerFactory";

function makePost(uuid: string, lang: Lang = "ja"): DumpPost {
  return {
    meta: {
      uuid,
      title: `post-${uuid}`,
      description: "",
      category: "techblog",
      tags: [],
      lang,
      created_at: "2024-01-01",
      updated_at: "2024-01-01",
    },
    rawMarkdown: "",
    compiledMarkdown: "",
    headings: [],
  };
}

function uuid(n: number): string {
  return `${n.toString(16).padStart(8, "0")}-0000-0000-0000-000000000000`;
}

function makeService(posts: DumpPost[]): BlogService {
  const filterPosts = vi.fn(async (lang?: Lang) =>
    lang ? posts.filter((p) => p.meta.lang === lang) : posts,
  );

  return new BlogService({
    list: async () => posts,
    retrieve: async () => posts[0],
    categories: async () => [],
    tags: async () => [],
    filterPosts,
    tagNetwork: async () => ({ nodes: [], edges: [] }),
  });
}

describe("PagerFactory", () => {
  describe("createGenerateMetadataFn", () => {
    it("returns the page-1 title when page === '1'", async () => {
      const factory = new PagerFactory("techblog", makeService([]));
      const fn = factory.createGenerateMetadataFn();

      const meta = await fn({ locale: "ja", page: "1" });

      expect(meta.title).toBe("techblog 記事一覧");
      expect(meta.openGraph?.url).toBe(
        "https://illumination-k.dev/ja/techblog/1",
      );
    });

    it("returns the paginated title for page > 1", async () => {
      const factory = new PagerFactory("paperstream", makeService([]));
      const fn = factory.createGenerateMetadataFn();

      const meta = await fn({ locale: "en", page: "3" });

      expect(meta.title).toContain("paperstream");
      expect(meta.openGraph?.url).toBe(
        "https://illumination-k.dev/en/paperstream/3",
      );
    });

    it("self-canonicalises page 1 and links every locale", async () => {
      const factory = new PagerFactory("techblog", makeService([]));
      const fn = factory.createGenerateMetadataFn();

      const meta = await fn({ locale: "en", page: "1" });

      expect(meta.alternates?.canonical).toBe(
        "https://illumination-k.dev/en/techblog/1",
      );
      // Every locale gets a forced page 1, so all three are linkable.
      expect(Object.keys(meta.alternates?.languages ?? {})).toEqual([
        "ja",
        "en",
        "es",
        "x-default",
      ]);
    });

    it("drops hreflang for locales that do not reach the requested page", async () => {
      // 11 ja posts → 2 ja pages; en and es only ever have page 1.
      const posts = Array.from({ length: 11 }, (_, i) => makePost(uuid(i + 1)));
      const factory = new PagerFactory("techblog", makeService(posts));
      const fn = factory.createGenerateMetadataFn();

      const meta = await fn({ locale: "ja", page: "2" });

      expect(meta.alternates?.canonical).toBe(
        "https://illumination-k.dev/ja/techblog/2",
      );
      expect(meta.alternates?.languages).toEqual({
        ja: "https://illumination-k.dev/ja/techblog/2",
        "x-default": "https://illumination-k.dev/ja/techblog/2",
      });
    });

    it("falls back to 'ja' when the locale param is invalid", async () => {
      const factory = new PagerFactory("techblog", makeService([]));
      const fn = factory.createGenerateMetadataFn();

      const meta = await fn({ locale: "fr", page: "1" });

      // ja dictionary contains 記事一覧
      expect(meta.title).toContain("記事一覧");
      // The URL is built from the validated locale, which falls back to "ja".
      expect(meta.openGraph?.url).toBe(
        "https://illumination-k.dev/ja/techblog/1",
      );
    });
  });

  describe("createGenerateStaticParamsFn", () => {
    it("emits one param per page for each locale, with at least one entry", async () => {
      const posts = [makePost(uuid(1)), makePost(uuid(2), "en")];
      const factory = new PagerFactory("techblog", makeService(posts));
      const params = await factory.createGenerateStaticParamsFn()();

      // Each locale yields at least one page, even when empty.
      const locales = new Set(params.map((p) => p.locale));
      expect(locales).toEqual(new Set(["ja", "en", "es"]));
      expect(params.every((p) => /^\d+$/.test(p.page))).toBe(true);
    });

    it("emits one fallback page even when a locale has zero posts", async () => {
      const factory = new PagerFactory("techblog", makeService([]));
      const params = await factory.createGenerateStaticParamsFn()();

      // 3 locales × 1 forced page each
      expect(params).toHaveLength(3);
      expect(params.every((p) => p.page === "1")).toBe(true);
    });
  });

  describe("loadPageProps", () => {
    it("builds the view props for the requested page", async () => {
      const posts: DumpPost[] = Array.from({ length: 3 }, (_, i) =>
        makePost(uuid(i + 1)),
      );
      const factory = new PagerFactory("techblog", makeService(posts));

      const props = await factory.loadPageProps({ locale: "ja", page: "1" });

      expect(props.locale).toBe("ja");
      expect(props.prefix).toBe("techblog");
      expect(props.heading).toBe("techblog 記事一覧");
      expect(props.pageInformation.curPage).toBe(1);
      expect(props.pageInformation.pagePostMetas).toHaveLength(3);
    });

    it("renders the pager view", async () => {
      const factory = new PagerFactory(
        "techblog",
        makeService([makePost(uuid(1))]),
      );
      const props = await factory.loadPageProps({ locale: "ja", page: "1" });

      const { getByText } = render(<PagerView {...props} />);
      expect(getByText("post-" + uuid(1))).toBeTruthy();
    });
  });
});
