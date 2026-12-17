import type { Lang } from "./lang";
import { McpExtensionMap } from "./McpExtensionMap";

/**
 * Server-rendered `McpExtensionMap` inside a mount point that
 * `scripts/post-enhancements.ts` hydrates on the client. MDX components are
 * rendered inside one static React tree, so Astro's `client:*` directives
 * cannot reach them; this marker is the hand-rolled equivalent.
 */
export function McpExtensionMapIsland({ lang = "ja" }: { lang?: Lang }) {
  return (
    <div data-island="mcp-extension-map">
      <McpExtensionMap lang={lang} />
    </div>
  );
}
