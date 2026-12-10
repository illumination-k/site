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

async function hydrateIslands() {
  const cmpTrees = document.querySelectorAll<HTMLElement>(
    "[data-island='cmp-tree']",
  );
  const setCoverPlaygrounds = document.querySelectorAll<HTMLElement>(
    "[data-island='set-cover-playground']",
  );
  const idealSandboxDiagrams = document.querySelectorAll<HTMLElement>(
    "[data-island='ideal-sandbox-diagram']",
  );
  if (
    cmpTrees.length === 0 &&
    setCoverPlaygrounds.length === 0 &&
    idealSandboxDiagrams.length === 0
  )
    return;

  const [
    { createElement },
    { hydrateRoot },
    { CmpTree },
    { SetCoverPlayground },
    { IdealSandboxDiagram },
  ] = await Promise.all([
    import("react"),
    import("react-dom/client"),
    import("@/features/articles/components/Post/CmpTree"),
    import("@/features/articles/components/Post/SetCoverPlayground"),
    import("@/features/articles/components/Post/IdealSandboxDiagram"),
  ]);
  for (const el of cmpTrees) {
    hydrateRoot(el, createElement(CmpTree));
  }
  for (const el of setCoverPlaygrounds) {
    hydrateRoot(el, createElement(SetCoverPlayground));
  }
  for (const el of idealSandboxDiagrams) {
    hydrateRoot(el, createElement(IdealSandboxDiagram));
  }
}

setUpCopyButtons();
setUpImageZoom();
void hydrateIslands();
