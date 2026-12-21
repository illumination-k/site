import { A2ADelegationFlow } from "./A2ADelegationFlow";
import type { Lang } from "./lang";

/**
 * Server-rendered `A2ADelegationFlow` inside a mount point that
 * `scripts/post-enhancements.ts` hydrates on the client. MDX components are
 * rendered inside one static React tree, so Astro's `client:*` directives
 * cannot reach them; this marker is the hand-rolled equivalent.
 */
export function A2ADelegationFlowIsland({ lang = "ja" }: { lang?: Lang }) {
  return (
    <div data-island="a2a-delegation-flow">
      <A2ADelegationFlow lang={lang} />
    </div>
  );
}
