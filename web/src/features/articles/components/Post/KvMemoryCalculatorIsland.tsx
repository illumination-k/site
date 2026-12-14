import { KvMemoryCalculator } from "./kv-cache/KvMemoryCalculator";
import type { Lang } from "./lang";

/**
 * Server-rendered `KvMemoryCalculator` inside a mount point that
 * `scripts/post-enhancements.ts` hydrates on the client (see
 * `SetCoverPlaygroundIsland`).
 */
export function KvMemoryCalculatorIsland({ lang = "ja" }: { lang?: Lang }) {
  return (
    <div data-island="kv-memory-calculator">
      <KvMemoryCalculator lang={lang} />
    </div>
  );
}
