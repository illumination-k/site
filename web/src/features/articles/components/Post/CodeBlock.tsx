import type { ComponentProps } from "react";

import { css } from "@/styled-system/css";

const copyButtonStyle = css({
  position: "absolute",
  top: 2,
  right: 2,
  px: 2,
  py: 1,
  rounded: "md",
  bg: "bg.elevated",
  color: "text.secondary",
  fontSize: "xs",
  cursor: "pointer",
  opacity: 0,
  transition: "opacity 0.2s",
  borderWidth: 1,
  borderColor: "border.default",
  _hover: { bg: "bg.surface", color: "text.primary" },
});

const wrapperStyle = css({
  position: "relative",
  _hover: {
    "& > button": {
      opacity: 1,
    },
  },
});

/**
 * Code block with a copy button. Rendered statically; the click behaviour is
 * attached by `scripts/post-enhancements.ts` through `data-copy-code`.
 */
export function CodeBlock(props: ComponentProps<"pre">) {
  return (
    <div className={wrapperStyle}>
      <pre {...props} />
      <button type="button" className={copyButtonStyle} data-copy-code>
        Copy
      </button>
    </div>
  );
}
