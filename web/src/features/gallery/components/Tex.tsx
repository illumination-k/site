import { css } from "@/styled-system/css";

import katex from "katex";

/**
 * KaTeX をビルド時に HTML へ描画する。ギャラリーのページは静的に出力される
 * ので、ブラウザには KaTeX の JS を送らず CSS だけを読み込めばよい。
 */
export function Tex({
  math,
  block = false,
}: {
  /** TeX source. A prop rather than children: Astro passes children as a slot. */
  math: string;
  block?: boolean;
}) {
  const html = katex.renderToString(math, {
    displayMode: block,
    throwOnError: true,
    output: "htmlAndMathml",
  });
  if (block) {
    return (
      <div
        className={css({
          overflowX: "auto",
          overflowY: "hidden",
          my: 3,
          py: 1,
        })}
        dangerouslySetInnerHTML={{ __html: html }}
      />
    );
  }
  return <span dangerouslySetInnerHTML={{ __html: html }} />;
}
