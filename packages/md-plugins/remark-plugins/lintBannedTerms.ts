import type { Root, Text } from "mdast";
import { visit } from "unist-util-visit";
import type { VFile } from "vfile";

const RULE_ID = "remark-lint-banned-terms";

/**
 * Terms banned in prose by the site's Japanese technical wording standards,
 * each with the message shown when the term is found. The recommended
 * replacement is part of the message because no single replacement fits
 * every context for every term (notably 壊れる).
 */
const BANNED_TERMS: ReadonlyArray<{ term: string; message: string }> = [
  {
    term: "作る側",
    message:
      "「作る側」は使用できません。「作成側」への置き換えを検討してください",
  },
  {
    term: "作り手",
    message:
      "「作り手」は使用できません。「作成者」への置き換えを検討してください",
  },
  {
    term: "行き先",
    message:
      "「行き先」は使用できません。「移行先」への置き換えを検討してください",
  },
  {
    term: "壊れる",
    message:
      "「壊れる」は使用できません。誰に何が義務づけられ、どの性質が失われるかを具体的に記述してください",
  },
];

/**
 * Banned expressions that cannot be listed as plain substrings because the
 * banned word inflects. Each entry is a pattern plus the message shown when
 * the pattern is found.
 *
 * 効く is a godan verb, so covering every inflection （効か・効き・効く・
 * 効け・効こ, plus the conjunctive 効い in 効いて・効いた） with substrings
 * would take one entry per form. The pattern 効[かきくけこい] matches
 * exactly the stem 効 followed by one of those inflection endings.
 * Established nouns such as 効果・効率・効力・効用・効能 and the
 * adjectives 有効・無効 can never match, because in those words 効 is not
 * followed by one of the inflection endings.
 */
const BANNED_PATTERNS: ReadonlyArray<{ pattern: RegExp; message: string }> = [
  {
    pattern: /効[かきくけこい]/,
    message:
      "「効く」は使用できません。「有効である」と記述するか、効果そのものを具体的に記述してください",
  },
];

/**
 * Report banned terms in prose.
 *
 * Only mdast "text" nodes are visited, so code blocks ("code"),
 * inline code ("inlineCode") and raw HTML ("html") are naturally excluded.
 *
 * At most one message is emitted per term or pattern per text node, even
 * when the node contains the same term several times, so a single
 * paragraph does not flood the output.
 */
export default function remarkLintBannedTerms() {
  return (ast: Root, file: VFile) => {
    visit(ast, "text", (node: Text) => {
      for (const { term, message } of BANNED_TERMS) {
        if (!node.value.includes(term)) {
          continue;
        }
        file.message(message, node.position, RULE_ID);
      }
      for (const { pattern, message } of BANNED_PATTERNS) {
        if (!pattern.test(node.value)) {
          continue;
        }
        file.message(message, node.position, RULE_ID);
      }
    });
  };
}
