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

    it("detects 効く with message and ruleId", async () => {
      const vfile = await createProcessor().process(
        "この設定が効くため、導入が進みます。",
      );
      expect(vfile.messages).toHaveLength(1);
      expect(vfile.messages[0].message).toBe(
        "「効く」は使用できません。「有効である」と記述するか、効果そのものを具体的に記述してください",
      );
      expect(vfile.messages[0].ruleId).toBe(RULE_ID);
    });

    it("detects the 効き inflection, including 効き目", async () => {
      const vfile = await createProcessor().process(
        "その効き目がよく分かります。代替の効きにくい要求もあります。",
      );
      expect(vfile.messages).toHaveLength(1);
      expect(vfile.messages[0].message).toContain("効く");
    });

    it("detects the 効い inflection", async () => {
      const vfile = await createProcessor().process(
        "設定が効いているつもりで、実際には効いていません。",
      );
      expect(vfile.messages).toHaveLength(1);
      expect(vfile.messages[0].message).toContain("効く");
    });

    it("detects the 効か inflection", async () => {
      const vfile = await createProcessor().process(
        "型の補完が効かないので、明記する必要があります。",
      );
      expect(vfile.messages).toHaveLength(1);
      expect(vfile.messages[0].message).toContain("効く");
    });

    it("detects the 効け inflection", async () => {
      const vfile = await createProcessor().process(
        "この方法が効けば十分です。",
      );
      expect(vfile.messages).toHaveLength(1);
      expect(vfile.messages[0].message).toContain("効く");
    });

    it("detects the 効こ inflection", async () => {
      const vfile = await createProcessor().process(
        "効こうにも効かないケースがあります。",
      );
      expect(vfile.messages).toHaveLength(1);
      expect(vfile.messages[0].message).toContain("効く");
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

    it("ignores established nouns containing 効 such as 効果 and 効率", async () => {
      const vfile = await createProcessor().process(
        "この方法は効果が高く、効率もよい。効力と効用、効能についても示されています。",
      );
      expect(vfile.messages).toHaveLength(0);
    });

    it("ignores 有効 and 無効 because they are not inflections of 効く", async () => {
      const vfile = await createProcessor().process(
        "設定は有効になっており、無効化もできます。有効なユーザーのみ対象です。",
      );
      expect(vfile.messages).toHaveLength(0);
    });

    it("ignores 効く in fenced code blocks and inline code", async () => {
      const vfile = await createProcessor().process(
        "```ts\n// 両方効く\n```\n\n用語 `効く` は避けてください。",
      );
      expect(vfile.messages).toHaveLength(0);
    });
  });
});
