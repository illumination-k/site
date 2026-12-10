import { KvMemoryCalculator } from "./kv-cache/KvMemoryCalculator";

/**
 * Server-rendered `KvMemoryCalculator` inside a mount point that
 * `scripts/post-enhancements.ts` hydrates on the client (see
 * `SetCoverPlaygroundIsland`).
 */
export function KvMemoryCalculatorIsland() {
  return (
    <div data-island="kv-memory-calculator">
      <KvMemoryCalculator />
    </div>
  );
}
