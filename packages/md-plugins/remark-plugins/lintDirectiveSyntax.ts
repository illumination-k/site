import type { Root, Text } from "mdast";
import type {
  ContainerDirective,
  LeafDirective,
} from "mdast-util-directive";
import { visit } from "unist-util-visit";
import type { VFile } from "vfile";

const RULE_ID = "remark-lint-directive-syntax";

// Directive names this site actually renders (see REMARK_PLUGINS,
// remarkDirectiveEmbedGenerator transformers, cli/src/embedFile.ts and
// cli/src/io.ts). A directive whose name is not listed here is left
// unrendered by the compile pipeline, so flag it at lint time.
const CONTAINER_DIRECTIVE_NAMES = new Set(["details", "figure"]);
const LEAF_DIRECTIVE_NAMES = new Set([
  "doi",
  "file",
  "gh",
  "gh-card",
  "gh-meta",
  "github",
  "isbn",
  "youtube",
]);
// Text directives (:name[...]) are intentionally NOT name-checked:
// tokens such as "UniProt:Q920D2[...]" in prose parse as text
// directives, so a whitelist would false-positive on them.

const KNOWN_DIRECTIVE_NAMES = new Set([
  ...CONTAINER_DIRECTIVE_NAMES,
  ...LEAF_DIRECTIVE_NAMES,
]);

// A directive that failed to parse (e.g. an unclosed "[" label) stays in
// the AST as plain text. Only colons followed by a known directive name
// are treated as a directive attempt, so prose such as "std::io" or
// "::before" is not flagged.
const UNPARSED_DIRECTIVE_PATTERN = new RegExp(
  `:{2,3}(${[...KNOWN_DIRECTIVE_NAMES].join("|")})\\b`,
  "g",
);

const CONTAINER_OPEN_PATTERN = /^:{3,}\s*(?:details|figure)\b/;
const CONTAINER_CLOSE_PATTERN = /^:{3,}\s*$/;
const CODE_FENCE_PATTERN = /^\s*(```|~~~)/;

/**
 * A container directive that is never closed silently swallows the rest
 * of the document when parsed, so detect it from the raw source: track
 * the balance of container openers vs. closing fences outside code
 * fences.
 */
function checkContainerBalance(file: VFile) {
  if (typeof file.value !== "string") {
    return;
  }

  const lines = file.value.split("\n");
  let inCodeFence = false;
  const openLines: number[] = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (CODE_FENCE_PATTERN.test(line)) {
      inCodeFence = !inCodeFence;
      continue;
    }
    if (inCodeFence) {
      continue;
    }
    if (CONTAINER_OPEN_PATTERN.test(line)) {
      openLines.push(i + 1);
    } else if (CONTAINER_CLOSE_PATTERN.test(line)) {
      if (openLines.length === 0) {
        file.message(
          "Closing directive fence \":::\" has no matching container directive opener",
          { line: i + 1, column: 1 },
          RULE_ID,
        );
      } else {
        openLines.pop();
      }
    }
  }

  for (const line of openLines) {
    file.message(
      "Container directive opened here is never closed with \":::\"",
      { line, column: 1 },
      RULE_ID,
    );
  }
}

export default function remarkLintDirectiveSyntax() {
  return (ast: Root, file: VFile) => {
    visit(ast, "text", (node: Text) => {
      UNPARSED_DIRECTIVE_PATTERN.lastIndex = 0;
      for (
        let m = UNPARSED_DIRECTIVE_PATTERN.exec(node.value);
        m !== null;
        m = UNPARSED_DIRECTIVE_PATTERN.exec(node.value)
      ) {
        file.message(
          `Directive syntax was not parsed (malformed directive?): "${m[0]}"`,
          node.position,
          RULE_ID,
        );
      }
    });

    visit(ast, "containerDirective", (node: ContainerDirective) => {
      if (!CONTAINER_DIRECTIVE_NAMES.has(node.name)) {
        file.message(
          `Unsupported container directive: ":::${node.name}" (supported: ${[...CONTAINER_DIRECTIVE_NAMES].map((n) => `:::${n}`).join(", ")})`,
          node.position,
          RULE_ID,
        );
      }
    });

    visit(ast, "leafDirective", (node: LeafDirective) => {
      if (!LEAF_DIRECTIVE_NAMES.has(node.name)) {
        file.message(
          `Unsupported leaf directive: "::${node.name}" (supported: ${[...LEAF_DIRECTIVE_NAMES].map((n) => `::${n}`).join(", ")})`,
          node.position,
          RULE_ID,
        );
      }
    });

    checkContainerBalance(file);
  };
}
