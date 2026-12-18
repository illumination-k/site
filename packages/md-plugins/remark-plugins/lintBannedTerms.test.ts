import rehypeStringify from "rehype-stringify";
import remarkGfm from "remark-gfm";
import remarkParse from "remark-parse";
import remarkRehype from "remark-rehype";
import { unified } from "unified";
import { describe, expect, it } from "vitest";

import remarkLintBannedTerms from "./lintBannedTerms";

function createProcessor() {
  return unified()
    .use(remarkParse)
    .use(remarkGfm)
    .use(remarkLintBannedTerms)
    .use(remarkRehype)
    .use(rehypeStringify);
}

const RULE_ID = "remark-lint-banned-terms";

describe("remarkLintBannedTerms", () => {
  describe("should report banned terms in prose", () => {
    it("detects 作る側 with message and ruleId", async () => {
      const vfile = await createProcessor().process(
        "クライアントを作る側にとって、この拡張は必須です。",
      );
      expect(vfile.messages).toHaveLength(1);
      expect(vfile.messages[0].message).toBe(
        "「作る側」は使用できません。「作成側」への置き換えを検討してください",
      );
      expect(vfile.messages[0].ruleId).toBe(RULE_ID);
      expect(vfile.messages[0].line).toBe(1);
    });

    it("detects 作り手", async () => {
      const vfile = await createProcessor().process("これは作り手の責任です。");
      expect(vfile.messages).toHaveLength(1);
      expect(vfile.messages[0].message).toBe(
        "「作り手」は使用できません。「作成者」への置き換えを検討してください",
      );
      expect(vfile.messages[0].ruleId).toBe(RULE_ID);
    });

    it("detects 行き先", async () => {
      const vfile = await createProcessor().process(
        "この拡張の行き先は Core です。",
      );
      expect(vfile.messages).toHaveLength(1);
      expect(vfile.messages[0].message).toBe(
        "「行き先」は使用できません。「移行先」への置き換えを検討してください",
      );
      expect(vfile.messages[0].ruleId).toBe(RULE_ID);
    });

    it("detects 壊れる", async () => {
      const vfile = await createProcessor().process(
        "コアに含めると前提が壊れるため、拡張に分離します。",
      );
      expect(vfile.messages).toHaveLength(1);
      expect(vfile.messages[0].message).toBe(
        "「壊れる」は使用できません。誰に何が義務づけられ、どの性質が失われるかを具体的に記述してください",
      );
      expect(vfile.messages[0].ruleId).toBe(RULE_ID);
    });

    it("reports each banned term once per text node", async () => {
      const vfile = await createProcessor().process(
        "作る側が決めると、作る側の前提が壊れる。",
      );
      expect(vfile.messages).toHaveLength(2);
      expect(vfile.messages.map((m) => m.message)).toEqual([
        "「作る側」は使用できません。「作成側」への置き換えを検討してください",
        "「壊れる」は使用できません。誰に何が義務づけられ、どの性質が失われるかを具体的に記述してください",
      ]);
    });

    it("reports separately for each paragraph", async () => {
      const vfile = await createProcessor().process(
        "作る側の視点です。\n\n行き先は未定です。",
      );
      expect(vfile.messages).toHaveLength(2);
      expect(vfile.messages.map((m) => m.line)).toEqual([1, 3]);
    });

    it("detects banned terms inside emphasis, list items and headings", async () => {
      const vfile = await createProcessor().process(
        "## 作り手の判断\n\n- 項目は壊れる\n- **行き先は Core**",
      );
      expect(vfile.messages).toHaveLength(3);
    });

    it("detects banned terms in table cells", async () => {
      const vfile = await createProcessor().process(
        "| 拡張 | 行き先 |\n| --- | --- |\n| Tasks | Core |",
      );
      expect(vfile.messages).toHaveLength(1);
      expect(vfile.messages[0].message).toContain("行き先");
    });
  });

  describe("should NOT report", () => {
    it("ignores text without banned terms", async () => {
      const vfile = await createProcessor().process(
        "作成側の判断として、この拡張の移行先は Core と決定しました。",
      );
      expect(vfile.messages).toHaveLength(0);
    });

    it("ignores 破壊的変更 because it does not contain 壊れる", async () => {
      const vfile = await createProcessor().process(
        "これは破壊的変更です。作成者は注意してください。",
      );
      expect(vfile.messages).toHaveLength(0);
    });

    it("ignores banned terms in fenced code blocks", async () => {
      const vfile = await createProcessor().process(
        "```ts\nconst s = '作る側と行き先';\n```",
      );
      expect(vfile.messages).toHaveLength(0);
    });

    it("ignores banned terms in inline code", async () => {
      const vfile = await createProcessor().process(
        "用語 `作り手` と `壊れる` は避けてください。",
      );
      expect(vfile.messages).toHaveLength(0);
    });
  });
});
