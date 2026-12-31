import { ApprovalMetricTimeline } from "./ApprovalMetricTimeline";
import type { Lang } from "./lang";

/**
 * Server-rendered `ApprovalMetricTimeline` inside a mount point that
 * `scripts/post-enhancements.ts` hydrates on the client. MDX components are
 * rendered inside one static React tree, so Astro's `client:*` directives
 * cannot reach them; this marker is the hand-rolled equivalent.
 */
export function ApprovalMetricTimelineIsland({ lang = "ja" }: { lang?: Lang }) {
  return (
    <div data-island="approval-metric-timeline">
      <ApprovalMetricTimeline lang={lang} />
    </div>
  );
}
