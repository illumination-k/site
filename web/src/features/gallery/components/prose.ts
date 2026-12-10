import { css } from "@/styled-system/css";

/**
 * ギャラリー本文の文字組み。
 *
 * 記事用の markdown スタイルは子孫セレクタ（`& ul` など）で効くため、本文に
 * 埋め込んだインタラクティブ部品の中身まで上書きしてしまう。ここでは直下の
 * 子要素だけに当て、部品の内部には干渉しない。
 */
export const galleryProse = css({
  lineHeight: "1.9",
  color: "text.primary",
  overflowWrap: "break-word",
  "& > h2": {
    fontSize: "2xl",
    fontWeight: "black",
    mt: 10,
    mb: 3,
    pb: 1,
    borderBottomWidth: 1,
    borderBottomColor: "border.default",
  },
  "& > h3": { fontSize: "xl", fontWeight: "bold", mt: 6, mb: 2 },
  "& > p": { my: 3 },
  "& > ul, & > ol": { my: 3, pl: 6 },
  "& > ul": { listStyleType: "disc" },
  "& > ol": { listStyleType: "decimal" },
  "& > ul > li, & > ol > li": { my: 1 },
  "& > p a, & > ul a, & > ol a": {
    color: "accent.primary",
    textDecoration: "underline",
    _hover: { color: "accent.hover" },
  },
  "& > p code, & > ul code": {
    bg: "code.inlineBg",
    color: "code.inlineText",
    rounded: "md",
    px: 1.5,
    fontSize: "0.9em",
  },
  "& > blockquote": {
    borderLeftWidth: 4,
    borderLeftColor: "accent.primary",
    bg: "bg.elevated",
    rounded: "md",
    px: 4,
    py: 2,
    my: 4,
    color: "text.secondary",
  },
  "& > div.table-wrapper": { my: 4, overflowX: "auto" },
  "& > div.table-wrapper table": {
    w: "full",
    borderCollapse: "collapse",
    fontSize: "sm",
    "& th, & td": {
      px: 3,
      py: 2,
      textAlign: "left",
      borderBottomWidth: 1,
      borderBottomColor: "border.default",
      whiteSpace: "nowrap",
    },
    "& th": { bg: "bg.elevated", fontWeight: "bold" },
  },
});
