import { render } from "@testing-library/react";
import type { DumpPost, Lang } from "common";
import { describe, expect, it } from "vitest";

import BlogService from "@/features/articles/service";

import {
  TagPagerFactory,
  TagPagerView,
  TagTopPageFactory,
  TagTopView,
} from "./tagFactory";

function makePost(
  uuid: string,
  tags: string[] = [],
  lang: Lang = "ja",
): DumpPost {
  return {
    meta: {
      uuid,
      title: `post-${uuid}`,
      description: "",
      category: "techblog",
      tags,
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
  return `${n.toString(16).padStart(8, "0")}-0000-4000-8000-000000000000`;
}

function makeService(opts: {
  posts?: DumpPost[];
  tags?: string[];
}): BlogService {
  const posts = opts.posts ?? [];
  const tags = opts.tags ?? [];
  return new BlogService({
    list: async () => posts,
    retrieve: async () => posts[0],
    categories: async () => [],
    tags: async () => tags,
    filterPosts: async (lang?: Lang, tag?: string) => {
      return posts.filter((p) => {
        if (lang && p.meta.lang !== lang) return false;
        if (tag && !p.meta.tags.includes(tag)) return false;
        return true;
      });
    },
    tagNetwork: async () => ({ nodes: [], edges: [] }),
  });
}

describe("TagPagerFactory", () => {
  describe("createGenerateMetadataFn", () => {
    it("returns the page-1 title when page === '1'", async () => {
      const factory = new TagPagerFactory("techblog", makeService({}));
      const fn = factory.createGenerateMetadataFn();

      const meta = await fn({ locale: "ja", tag: "rust", page: "1" });

      expect(meta.title).toContain("rust");
      expect(meta.openGraph?.url).toBe(
        "https://illumination-k.dev/ja/techblog/tag/rust/1",
      );
    });

    it("returns the paginated title for page > 1", async () => {
      const factory = new TagPagerFactory("paperstream", makeService({}));
      const fn = factory.createGenerateMetadataFn();

      const meta = await fn({ locale: "ja", tag: "go", page: "2" });

      expect(meta.openGraph?.url).toBe(
        "https://illumination-k.dev/ja/paperstream/tag/go/2",
      );
      expect(meta.title).toContain("go");
    });
  });

  describe("createGenerateStaticParamsFn", () => {
    it("emits one entry per (locale, tag, page) triple", async () => {
      const posts = [makePost(uuid(1), ["rust"]), makePost(uuid(2), ["go"])];
      const factory = new TagPagerFactory(
        "techblog",
        makeService({ posts, tags: ["rust", "go"] }),
      );
      const params = await factory.createGenerateStaticParamsFn()();

      // Each tag yields ≥0 pages per locale; rust + go each have 1 post in ja
      // (and zero in en/es), so we expect 2 entries (rust/ja/1 and go/ja/1).
      const jaParams = params.filter((p) => p.locale === "ja");
      expect(jaParams.map((p) => p.tag).sort()).toEqual(["go", "rust"]);
      expect(jaParams.every((p) => p.page === "1")).toBe(true);
    });

    it("emits no entries when there are no tags", async () => {
      const factory = new TagPagerFactory(
        "techblog",
        makeService({ tags: [] }),
      );
      const params = await factory.createGenerateStaticParamsFn()();
      expect(params).toEqual([]);
    });
  });

  describe("loadPageProps", () => {
    it("builds the view props for the tag page", async () => {
      const factory = new TagPagerFactory(
        "techblog",
        makeService({
          posts: [makePost(uuid(1), ["rust"])],
          tags: ["rust"],
        }),
      );

      const props = await factory.loadPageProps({
        locale: "ja",
        tag: "rust",
        page: "1",
      });

      expect(props.tag).toBe("rust");
      expect(props.pageInformation.pagePostMetas).toHaveLength(1);

      const { container } = render(<TagPagerView {...props} />);
      expect(container.querySelector("article")).toBeTruthy();
    });
  });
});

describe("TagTopPageFactory", () => {
  it("createGenerateMetadataFn builds tag list metadata", async () => {
    const factory = new TagTopPageFactory("techblog", makeService({}));
    const fn = factory.createGenerateMetadataFn();

    const meta = await fn({ locale: "ja" });

    expect(meta.title).toContain("techblog");
    expect(meta.openGraph?.url).toBe(
      "https://illumination-k.dev/ja/techblog/tag",
    );
  });

  it("loadPageProps lists all tags from the repo", async () => {
    const factory = new TagTopPageFactory(
      "techblog",
      makeService({ tags: ["rust", "go", "ts"] }),
    );
    const props = await factory.loadPageProps({ locale: "ja" });
    expect(props.tags).toEqual(["rust", "go", "ts"]);

    const { container } = render(<TagTopView {...props} />);
    expect(
      container.querySelector('a[href="/ja/techblog/tag/network"]'),
    ).toBeTruthy();
    expect(
      container.querySelectorAll('a[href^="/ja/techblog/tag/"]'),
    ).toHaveLength(4);
  });
});
