import rehypeKatex from "rehype-katex";
import rehypeMermaid from "rehype-mermaid";

import remarkDirective from "remark-directive";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import remarkMdx from "remark-mdx";

import rehypePrism from "./rehype-plugins/rehypePrism";
import {
  DetailsDirective,
  FigureDirective,
  attachIdToHeadings,
  codeTitle,
  lintBannedTerms,
  lintDirectiveSyntax,
  lintNoEmDash,
  lintUnrenderedEmphasis,
} from "./remark-plugins";
import remarkDirectiveEmbedGenerator, {
  GithubCardTransformer,
  GithubMetaTransformer,
  GithubTransformer,
} from "./remark-plugins/embed";
import { DoiTransformer } from "./remark-plugins/embed/doi";
import { YouTubeTransformer } from "./remark-plugins/embed/youtube";

export const REMARK_PLUGINS = [
  remarkGfm,
  remarkMath,
  remarkDirective,
  attachIdToHeadings,
  codeTitle,
  DetailsDirective,
  FigureDirective,
  remarkDirectiveEmbedGenerator([
    new GithubTransformer(),
    new GithubCardTransformer(),
    new GithubMetaTransformer(),
    new YouTubeTransformer(),
    new DoiTransformer(),
  ]),
  remarkMdx,
];

export const REHYPE_PLUGINS = {
  rehypeKatex,
  rehypeMermaid,
  rehypePrism,
};

export const REMARK_LINT_PLUGINS = [
  lintUnrenderedEmphasis,
  lintDirectiveSyntax,
  lintNoEmDash,
  lintBannedTerms,
];

export {
  lintBannedTerms,
  lintDirectiveSyntax,
  lintNoEmDash,
  lintUnrenderedEmphasis,
} from "./remark-plugins";

// Re-exported so cli's lint processor can parse directives without
// depending on remark-directive directly.
export { default as remarkDirective } from "remark-directive";

export {
  fetchWithRetry,
  type FetchOptions,
  type FetchResponse,
  type FetchResponseType,
} from "./fetch";
export { cachedFetch } from "./cachedFetch";
export { getCacheKey, cacheGet, cacheSet, getDefaultCacheDir } from "./cache";
export { default as remarkDirectiveEmbedGenerator } from "./remark-plugins/embed";
export {
  BookTransformer,
  type BookTransformerOptions,
} from "./remark-plugins/embed/book";
