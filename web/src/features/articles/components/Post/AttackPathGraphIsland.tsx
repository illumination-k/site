import { AttackPathGraph } from "./AttackPathGraph";
import type { Lang } from "./lang";

/**
 * Server-rendered `AttackPathGraph` inside a mount point that
 * `scripts/post-enhancements.ts` hydrates on the client. MDX components are
 * rendered inside one static React tree, so Astro's `client:*` directives
 * cannot reach them; this marker is the hand-rolled equivalent.
 */
export function AttackPathGraphIsland({ lang = "ja" }: { lang?: Lang }) {
  return (
    <div data-island="attack-path-graph">
      <AttackPathGraph lang={lang} />
    </div>
  );
}
