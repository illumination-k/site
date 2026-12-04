import { CmpTree } from "./CmpTree";

/**
 * Server-rendered `CmpTree` inside a mount point that
 * `scripts/post-enhancements.ts` hydrates on the client. MDX components are
 * rendered inside one static React tree, so Astro's `client:*` directives
 * cannot reach them; this marker is the hand-rolled equivalent.
 */
export function CmpTreeIsland() {
  return (
    <div data-island="cmp-tree">
      <CmpTree />
    </div>
  );
}
