import type { Root, Text } from "mdast";
import { visit } from "unist-util-visit";
import type { VFile } from "vfile";

const RULE_ID = "remark-lint-no-em-dash";

// Only EM DASH (U+2014). EN DASH (U+2013) and hyphen-minus are allowed.
const EM_DASH = "—";

/**
 * Report em dashes (—) in prose.
 *
 * Only mdast "text" nodes are visited, so code blocks ("code"),
 * inline code ("inlineCode") and raw HTML ("html") are naturally excluded.
 *
 * At most one message is emitted per text node, even when the node contains
 * several em dashes, so a single paragraph does not flood the output.
 */
export default function remarkLintNoEmDash() {
  return (ast: Root, file: VFile) => {
    visit(ast, "text", (node: Text) => {
      if (!node.value.includes(EM_DASH)) {
        return;
      }
      file.message(
        "em dash（—）は使用できません。読点や括弧への置き換えを検討してください",
        node.position,
        RULE_ID,
      );
    });
  };
}
