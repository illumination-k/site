import { KvCacheAnimator } from "./kv-cache/KvCacheAnimator";
import type { Lang } from "./lang";

/**
 * Server-rendered `KvCacheAnimator` inside a mount point that
 * `scripts/post-enhancements.ts` hydrates on the client (see
 * `SetCoverPlaygroundIsland`).
 */
export function KvCacheAnimatorIsland({ lang = "ja" }: { lang?: Lang }) {
  return (
    <div data-island="kv-cache-animator">
      <KvCacheAnimator lang={lang} />
    </div>
  );
}
