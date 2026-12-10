import { KvCacheAnimator } from "./kv-cache/KvCacheAnimator";

/**
 * Server-rendered `KvCacheAnimator` inside a mount point that
 * `scripts/post-enhancements.ts` hydrates on the client (see
 * `SetCoverPlaygroundIsland`).
 */
export function KvCacheAnimatorIsland() {
  return (
    <div data-island="kv-cache-animator">
      <KvCacheAnimator />
    </div>
  );
}
