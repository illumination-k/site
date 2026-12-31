/**
 * Client-side behaviour for article bodies. Article markup is rendered to
 * static HTML at build time, so the few interactive bits are attached here
 * instead of shipping React for the whole article.
 */
import { css } from "@/styled-system/css";

const overlayStyle = css({
  position: "fixed",
  inset: 0,
  zIndex: 9999,
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  bg: "rgba(0, 0, 0, 0.8)",
  cursor: "zoom-out",
  animation: "fadeIn 0.2s ease-out",
});

const zoomedImageStyle = css({
  maxWidth: "90vw",
  maxHeight: "90vh",
  objectFit: "contain",
  rounded: "lg",
  animation: "scaleIn 0.2s ease-out",
});

function setUpCopyButtons() {
  document.addEventListener("click", (event) => {
    const button = (event.target as Element | null)?.closest<HTMLButtonElement>(
      "button[data-copy-code]",
    );
    if (!button) return;
    const code = button.parentElement?.querySelector("pre code");
    if (!code) return;
    navigator.clipboard.writeText(code.textContent ?? "").then(() => {
      button.textContent = "Copied!";
      setTimeout(() => {
        button.textContent = "Copy";
      }, 2000);
    });
  });
}

function setUpImageZoom() {
  document.addEventListener("click", (event) => {
    const image = (event.target as Element | null)?.closest<HTMLImageElement>(
      "img[data-zoomable]",
    );
    if (!image) return;

    const overlay = document.createElement("div");
    overlay.className = overlayStyle;
    const zoomed = document.createElement("img");
    zoomed.src = image.currentSrc || image.src;
    zoomed.alt = image.alt;
    zoomed.className = zoomedImageStyle;
    overlay.append(zoomed);

    const close = () => {
      overlay.remove();
      document.removeEventListener("keydown", onKey);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    overlay.addEventListener("click", close);
    document.addEventListener("keydown", onKey);
    document.body.append(overlay);
  });
}

/**
 * `[data-island]` mount points rendered by the `*Island` MDX components.
 * Each component is loaded only when its marker is on the page.
 */
type IslandLang = "ja" | "en" | "es";

const ISLANDS: Record<
  string,
  () => Promise<import("react").ComponentType<{ lang?: IslandLang }>>
> = {
  "agent-approval-diagram": () =>
    import("@/features/articles/components/Post/AgentApprovalDiagram").then(
      (m) => m.AgentApprovalDiagram,
    ),
  "approval-metric-timeline": () =>
    import("@/features/articles/components/Post/ApprovalMetricTimeline").then(
      (m) => m.ApprovalMetricTimeline,
    ),
  "attack-path-graph": () =>
    import("@/features/articles/components/Post/AttackPathGraph").then(
      (m) => m.AttackPathGraph,
    ),
  "cmp-tree": () =>
    import("@/features/articles/components/Post/CmpTree").then(
      (m) => m.CmpTree,
    ),
  "set-cover-playground": () =>
    import("@/features/articles/components/Post/SetCoverPlayground").then(
      (m) => m.SetCoverPlayground,
    ),
  "ideal-sandbox-diagram": () =>
    import("@/features/articles/components/Post/IdealSandboxDiagram").then(
      (m) => m.IdealSandboxDiagram,
    ),
  "kv-cache-animator": () =>
    import("@/features/articles/components/Post/kv-cache/KvCacheAnimator").then(
      (m) => m.KvCacheAnimator,
    ),
  "kv-memory-calculator": () =>
    import("@/features/articles/components/Post/kv-cache/KvMemoryCalculator").then(
      (m) => m.KvMemoryCalculator,
    ),
  "mcp-extension-map": () =>
    import("@/features/articles/components/Post/McpExtensionMap").then(
      (m) => m.McpExtensionMap,
    ),
};

async function hydrateIslands() {
  const targets = Object.entries(ISLANDS)
    .map(([name, load]) => ({
      load,
      elements: document.querySelectorAll<HTMLElement>(
        `[data-island='${name}']`,
      ),
    }))
    .filter(({ elements }) => elements.length > 0);
  if (targets.length === 0) return;

  const [{ createElement }, { hydrateRoot }] = await Promise.all([
    import("react"),
    import("react-dom/client"),
  ]);
  // `<html lang>` is the route locale (`ja` / `en` / `es`); normalize
  // defensively so a region-suffixed value (`en-US`) still resolves.
  const rawLang = document.documentElement.lang.split("-")[0].toLowerCase();
  const lang: IslandLang =
    rawLang === "en" || rawLang === "es" ? rawLang : "ja";
  await Promise.all(
    targets.map(async ({ load, elements }) => {
      const Component = await load();
      for (const el of elements) {
        hydrateRoot(el, createElement(Component, { lang }));
      }
    }),
  );
}

setUpCopyButtons();
setUpImageZoom();
void hydrateIslands();
