import { IdealSandboxDiagram } from "./IdealSandboxDiagram";

/**
 * Server-rendered `IdealSandboxDiagram` inside a mount point that
 * `scripts/post-enhancements.ts` hydrates on the client. MDX components are
 * rendered inside one static React tree, so Astro's `client:*` directives
 * cannot reach them; this marker is the hand-rolled equivalent.
 */
export function IdealSandboxDiagramIsland() {
  return (
    <div data-island="ideal-sandbox-diagram">
      <IdealSandboxDiagram />
    </div>
  );
}
