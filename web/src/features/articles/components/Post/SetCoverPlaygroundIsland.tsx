import { SetCoverPlayground } from "./SetCoverPlayground";

/**
 * Server-rendered `SetCoverPlayground` inside a mount point that
 * `scripts/post-enhancements.ts` hydrates on the client. MDX components are
 * rendered inside one static React tree, so Astro's `client:*` directives
 * cannot reach them; this marker is the hand-rolled equivalent.
 */
export function SetCoverPlaygroundIsland() {
  return (
    <div data-island="set-cover-playground">
      <SetCoverPlayground />
    </div>
  );
}
