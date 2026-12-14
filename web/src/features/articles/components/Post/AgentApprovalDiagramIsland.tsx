import { AgentApprovalDiagram } from "./AgentApprovalDiagram";

/**
 * Server-rendered `AgentApprovalDiagram` inside a mount point that
 * `scripts/post-enhancements.ts` hydrates on the client. MDX components are
 * rendered inside one static React tree, so Astro's `client:*` directives
 * cannot reach them; this marker is the hand-rolled equivalent.
 */
export function AgentApprovalDiagramIsland() {
  return (
    <div data-island="agent-approval-diagram">
      <AgentApprovalDiagram />
    </div>
  );
}
