import rehypeStringify from "rehype-stringify";
import remarkGfm from "remark-gfm";
import remarkParse from "remark-parse";
import remarkRehype from "remark-rehype";
import { unified } from "unified";
import { describe, expect, it } from "vitest";

import remarkLintNoEmDash from "./lintNoEmDash";

function createProcessor() {
  return unified()
    .use(remarkParse)
    .use(remarkGfm)
    .use(remarkLintNoEmDash)
    .use(remarkRehype)
    .use(rehypeStringify);
}

const EXPECTED_MESSAGE =
  "em dash（—）は使用できません。読点や括弧への置き換えを検討してください";

describe("remarkLintNoEmDash", () => {
  describe("should report em dash in prose", () => {
    it("detects em dash in a Japanese sentence with message and ruleId", async () => {
      const vfile = await createProcessor().process(
        "これは例です—ここで区切ります。",
      );
      expect(vfile.messages).toHaveLength(1);
      expect(vfile.messages[0].message).toBe(EXPECTED_MESSAGE);
      expect(vfile.messages[0].ruleId).toBe("remark-lint-no-em-dash");
      expect(vfile.messages[0].line).toBe(1);
    });

    it("reports once per text node even with multiple em dashes", async () => {
      const vfile = await createProcessor().process(
        "前置き—本題—後置き—まとめ",
      );
      expect(vfile.messages).toHaveLength(1);
    });

    it("reports separately for each paragraph", async () => {
      const vfile = await createProcessor().process(
        "一段落目—です。\n\n二段落目—です。",
      );
      expect(vfile.messages).toHaveLength(2);
      expect(vfile.messages.map((m) => m.line)).toEqual([1, 3]);
    });

    it("detects em dash inside emphasis and list items", async () => {
      const vfile = await createProcessor().process(
        "- 項目—説明\n- **強調—テキスト**",
      );
      expect(vfile.messages).toHaveLength(2);
    });

    it("detects em dash in headings", async () => {
      const vfile = await createProcessor().process("## 見出し—副題");
      expect(vfile.messages).toHaveLength(1);
    });
  });

  describe("should NOT report", () => {
    it("ignores text without em dash", async () => {
      const vfile = await createProcessor().process(
        "これは普通の文です。読点、括弧（補足）を使います。",
      );
      expect(vfile.messages).toHaveLength(0);
    });

    it("ignores em dash in fenced code blocks", async () => {
      const vfile = await createProcessor().process(
        "```ts\nconst s = 'a—b';\n```",
      );
      expect(vfile.messages).toHaveLength(0);
    });

    it("ignores em dash in inline code", async () => {
      const vfile = await createProcessor().process(
        "コード `a—b` を参照してください。",
      );
      expect(vfile.messages).toHaveLength(0);
    });

    it("ignores en dash (U+2013)", async () => {
      const vfile = await createProcessor().process("範囲は 1–10 です。");
      expect(vfile.messages).toHaveLength(0);
    });

    it("ignores hyphen-minus", async () => {
      const vfile = await createProcessor().process(
        "well-known な仕組み - 補足",
      );
      expect(vfile.messages).toHaveLength(0);
    });
  });
});
