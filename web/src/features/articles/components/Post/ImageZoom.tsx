import { css } from "@/styled-system/css";

const thumbnailStyle = css({
  cursor: "zoom-in",
});

/**
 * Article image that opens a full-screen preview on click. Rendered
 * statically; `scripts/post-enhancements.ts` opens the overlay for every
 * `img[data-zoomable]`.
 */
export function ImageZoom(props: React.ComponentProps<"img">) {
  return (
    // biome-ignore lint/a11y/useKeyboardHandler: zoom is supplementary
    <img
      {...props}
      className={thumbnailStyle}
      alt={props.alt ?? ""}
      data-zoomable
    />
  );
}
