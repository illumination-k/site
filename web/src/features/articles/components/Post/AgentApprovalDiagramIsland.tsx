import { AgentApprovalDiagram } from "./AgentApprovalDiagram";
import type { Lang } from "./lang";

/**
 * Server-rendered `AgentApprovalDiagram` inside a mount point that
 * `scripts/post-enhancements.ts` hydrates on the client. MDX components are
 * rendered inside one static React tree, so Astro's `client:*` directives
 * cannot reach them; this marker is the hand-rolled equivalent.
 */
export function AgentApprovalDiagramIsland({ lang = "ja" }: { lang?: Lang }) {
  return (
    <div data-island="agent-approval-diagram">
      <AgentApprovalDiagram lang={lang} />
    </div>
  );
}
