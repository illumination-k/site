import rehypeStringify from "rehype-stringify";
import remarkDirective from "remark-directive";
import remarkGfm from "remark-gfm";
import remarkParse from "remark-parse";
import remarkRehype from "remark-rehype";
import { unified } from "unified";
import { describe, expect, it } from "vitest";

import remarkLintDirectiveSyntax from "./lintDirectiveSyntax";

function createProcessor() {
  return unified()
    .use(remarkParse)
    .use(remarkGfm)
    .use(remarkDirective)
    .use(remarkLintDirectiveSyntax)
    .use(remarkRehype)
    .use(rehypeStringify);
}

async function lint(markdown: string) {
  const vfile = await createProcessor().process(markdown);
  return vfile.messages;
}

describe("remarkLintDirectiveSyntax", () => {
  describe("should NOT report errors for valid directives", () => {
    it("accepts a figure container directive", async () => {
      const messages = await lint(
        ":::figure[システム構成図]\n![arch](./assets/arch.png)\n:::\n",
      );
      expect(messages).toHaveLength(0);
    });

    it("accepts a details container directive", async () => {
      const messages = await lint(":::details[タイトル]\n本文\n:::\n");
      expect(messages).toHaveLength(0);
    });

    it("accepts leaf directives used by embeds", async () => {
      const messages = await lint(
        "::gh-card[illumination-k/site]\n\n::file[./flake.nix]\n\n::youtube[abc123]\n",
      );
      expect(messages).toHaveLength(0);
    });

    it("accepts a gh-meta text directive", async () => {
      const messages = await lint(
        "詳細は :gh-meta[illumination-k/site] を参照。\n",
      );
      expect(messages).toHaveLength(0);
    });

    it("ignores directive-like text in code blocks and inline code", async () => {
      const messages = await lint(
        "```\n:::figure[broken\n```\n\n`:::figure[broken` と `std::io` はコードです。\n",
      );
      expect(messages).toHaveLength(0);
    });

    it("ignores colons in plain prose", async () => {
      const messages = await lint("時刻は 12:30 で、std::io を使います。\n");
      expect(messages).toHaveLength(0);
    });

    it("ignores accession-like tokens that parse as text directives", async () => {
      const messages = await lint("UniProt:Q920D2[gene] を参照します。\n");
      expect(messages).toHaveLength(0);
    });
  });

  describe("should report errors for malformed directives", () => {
    it("reports a figure label with a missing closing bracket", async () => {
      const messages = await lint(
        ":::figure[キャプション\n![arch](./assets/arch.png)\n:::\n",
      );
      expect(messages.length).toBeGreaterThan(0);
      expect(messages[0].ruleId).toBe("remark-lint-directive-syntax");
    });

    it("reports an unclosed container directive", async () => {
      const messages = await lint(
        ":::figure[キャプション]\n![arch](./assets/arch.png)\n",
      );
      expect(messages.length).toBeGreaterThan(0);
      expect(String(messages[0].message)).toContain("never closed");
    });

    it("reports a closing fence without an opener", async () => {
      const messages = await lint("本文です。\n\n:::\n");
      expect(messages.length).toBeGreaterThan(0);
      expect(String(messages[0].message)).toContain("no matching");
    });

    it("reports an unsupported container directive", async () => {
      const messages = await lint(":::unknown[タイトル]\n本文\n:::\n");
      expect(messages.length).toBeGreaterThan(0);
      expect(String(messages[0].message)).toContain(":::unknown");
    });

    it("reports an unsupported leaf directive", async () => {
      const messages = await lint("::unknown[foo]\n");
      expect(messages.length).toBeGreaterThan(0);
      expect(String(messages[0].message)).toContain("::unknown");
    });

    it("reports a container-only directive used as a leaf directive", async () => {
      const messages = await lint("::figure[キャプション]\n");
      expect(messages.length).toBeGreaterThan(0);
      expect(String(messages[0].message)).toContain("::figure");
    });
  });
});
