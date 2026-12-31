import "katex/dist/katex.min.css";
import "./prisma-tokens.css";

import { css } from "@/styled-system/css";

import type { RunOptions } from "@mdx-js/mdx";
import { runSync } from "@mdx-js/mdx";
import * as runtime from "react/jsx-runtime";

import { AgentApprovalDiagramIsland } from "./AgentApprovalDiagramIsland";
import { ApprovalMetricTimelineIsland } from "./ApprovalMetricTimelineIsland";
import { AttackPathGraphIsland } from "./AttackPathGraphIsland";
import { CmpTreeIsland } from "./CmpTreeIsland";
import { CodeBlock } from "./CodeBlock";
import { IdealSandboxDiagramIsland } from "./IdealSandboxDiagramIsland";
import { ImageZoom } from "./ImageZoom";
import { KvCacheAnimatorIsland } from "./KvCacheAnimatorIsland";
import { KvMemoryCalculatorIsland } from "./KvMemoryCalculatorIsland";
import type { Lang } from "./lang";
import { McpExtensionMapIsland } from "./McpExtensionMapIsland";
import { SetCoverPlaygroundIsland } from "./SetCoverPlaygroundIsland";
import { Me, P5, P7, S5, S7, Seq, T7 } from "../Seq/Seq";

const style = css({
  // label: "markdown",
  overflowWrap: "break-word",
  wordBreak: "break-word",
  maxWidth: "100%",
  "& h1,h2,h3,h4,h5,h6": {
    fontFamily: "sans",
    px: 2,
    my: 3,
    color: "text.primary",
  },
  "& h1": { fontWeight: "black", fontSize: "3xl", mt: 2, mb: 3 },
  "& h2": {
    fontWeight: "black",
    fontSize: "2xl",
    borderBottomWidth: "thin",
    borderBottomColor: "border.default",
    pb: 1,
  },
  "& h3": {
    fontWeight: "bold",
    fontSize: "xl",
  },

  "& h4": {
    fontWeight: "bold",
    fontSize: "xl",
  },
  "& h5": { fontWeight: "semibold", fontSize: "lg" },
  "& h6": { fontWeight: "semibold" },

  "& ul": {
    listStyleType: "disc",
    listStylePosition: "outside",
    my: 2,
    pl: 6,
    "& li": {
      my: 1,
      "& ul": { listStyleType: "circle", pl: 4 },
    },
  },

  "& ol": {
    listStyleType: "decimal",
    listStylePosition: "outside",
    my: 2,
    pl: 6,
    "& li": {
      my: 1,
    },
  },

  "& a": {
    color: "accent.primary",
    textDecoration: "underline",
    _hover: { color: "accent.hover" },
  },

  "& blockquote": {
    borderLeftWidth: 4,
    borderLeftColor: "accent.primary",
    bg: "bg.elevated",
    rounded: "md",
    px: 2,
    py: 1,
    my: 2,
    color: "text.secondary",
  },

  "& p": { my: 2, px: 2, color: "text.primary" },

  "& img": { my: 4, rounded: "lg" },

  "& figure": {
    my: 4,
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    "& img": {
      my: 0,
      rounded: "lg",
    },
  },
  "& figcaption": {
    mt: 2,
    fontSize: "sm",
    color: "text.secondary",
    textAlign: "center",
  },

  // rounded table with horizontal scroll wrapper
  "& div.table-wrapper": {
    my: 4,
    mx: 1,
    overflowX: "auto",
    rounded: "lg",
    WebkitOverflowScrolling: "touch",
  },

  "& table": {
    w: "full",
    minW: "fit-content",
    borderCollapse: "collapse",
    "& th,td": {
      px: 3,
      textAlign: "left",
      whiteSpace: "nowrap",
    },
    "& thead": {
      "& tr": {
        bg: "table.headerBg",
        "& th": { py: 2, color: "text.primary" },
      },
      "& th:first-child": { borderTopLeftRadius: "lg" },
      "& th:last-child": { borderTopRightRadius: "lg" },
    },

    "& tbody": {
      "& tr": {
        "& td": { py: 2, color: "text.primary" },
      },
      "& tr:nth-child(even)": {
        bg: "bg.surface",
      },
      "& tr:nth-child(odd)": {
        bg: "bg.page",
      },
      "& tr:last-child": {
        "& td": { pb: 3 },
        "& td:first-child": { borderBottomLeftRadius: "lg" },
        "& td:last-child": { borderBottomRightRadius: "lg" },
      },
    },
  },

  // code
  "& code": {
    bg: "code.inlineBg",
    rounded: "md",
    px: 1.5,
    color: "code.inlineText",
    whiteSpace: "pre-wrap",
  },

  "& pre": {
    my: 4,
    py: 2,
    px: 0,
    bg: "code.blockBg",
    fontFamily: "mono",
    rounded: "xl",
    overflowX: "auto",
    wordBreak: "normal",
    overflowWrap: "normal",
    borderWidth: 1,
    borderColor: "border.default",
    "& code": {
      px: 0,
      bg: "code.blockBg",
      color: "text.primary",
      whiteSpace: "pre",
      wordBreak: "normal",
      overflowWrap: "normal",
      "& span.code-line": {
        px: 4,
      },
    },
  },

  // embed
  "& div.github-embed": {
    bg: "code.blockBg",
    rounded: "lg",
    borderColor: "border.default",
    borderWidth: "1",
    m: 1,
    '& code[class*="language-"], & pre[class*="language-"]': {
      my: 1,
      rounded: "unset",
      "& span.code-line": {
        px: 10,
      },
      "& span.line-number::before": {
        ml: -7,
        content: "attr(line)",
        mr: 4,
        textAlign: "right",
        color: "text.tertiary",
      },
    },
    "& a.github-embed-title": {
      fontSize: "sm",
      color: "accent.primary",
      px: 4,
      textAlign: "right",
      overflowWrap: "anywhere",
    },
  },

  // code-title
  "& div.code-title-container": {
    bg: "bg.elevated",
    rounded: "lg",
    m: 1,
    pb: 0,
    "& code, & pre": {
      roundedTop: "unset",
      "& span.code-line": {
        px: 4,
      },
    },

    "& p.code-title": {
      px: 4,
      mb: -4,
      py: 1,
      fontWeight: "bold",
      color: "accent.primary",
    },
  },

  // gh-card
  "& div.gh-card": {
    py: 2,
  },

  // book-card (Amazon affiliate)
  "& div.book-card": {
    display: "flex",
    gap: 4,
    p: 4,
    my: 4,
    borderWidth: 1,
    borderColor: "border.default",
    rounded: "lg",
    bg: "bg.surface",
    "& a": {
      textDecoration: "none",
    },
    "& img.book-card-thumbnail": {
      w: "120px",
      h: "auto",
      objectFit: "contain",
      rounded: "md",
      my: 0,
      flexShrink: 0,
    },
    "& div.book-card-info": {
      display: "flex",
      flexDirection: "column",
      gap: 1,
    },
    "& p.book-card-authors": {
      color: "text.secondary",
      fontSize: "sm",
      my: 0,
    },
    "& a.book-card-amazon-link": {
      display: "inline-block",
      bg: "#FF9900",
      color: "white",
      px: 3,
      py: 1,
      rounded: "md",
      fontSize: "sm",
      mt: "auto",
      w: "fit-content",
      textDecoration: "none",
      _hover: { bg: "#E68A00", color: "white" },
    },
  },

  // gh-meta
  "& span.gh-meta": {
    display: "inline-flex",
    alignItems: "center",
    gap: 2,
    fontSize: "sm",
    flexWrap: "wrap",
    "& a.gh-meta-repo-name": {
      fontWeight: "bold",
      color: "accent.primary",
    },
    "& span.gh-meta-stars": {
      color: "text.secondary",
    },
    "& span.gh-meta-updated": {
      color: "text.tertiary",
      fontSize: "xs",
    },
  },

  // math
  "& div.math-display": {
    wordBreak: "normal",
    overflowWrap: "normal",
    whiteSpace: "pre",
    overflowX: "auto",
  },

  // mermaid
  "& svg[id^='mermaid-']": {
    display: "block",
    mx: "auto",
    my: 4,
    maxWidth: "100%",
    height: "auto",
  },
});

function TableWrapper(props: React.ComponentProps<"table">) {
  return (
    <div className="table-wrapper">
      <table {...props} />
    </div>
  );
}

export interface MdViewProps {
  compiledMarkdown: string;
  /** Language passed to the interactive article components (islands). */
  lang?: Lang;
}

export default function MdView({ compiledMarkdown, lang = "ja" }: MdViewProps) {
  const runOptions: RunOptions = { ...runtime };
  const Content = runSync(compiledMarkdown, runOptions).default;

  return (
    <article className={style}>
      <Content
        components={{
          Seq,
          P5,
          P7,
          S5,
          S7,
          T7,
          Me,
          AgentApprovalDiagram: () => (
            <AgentApprovalDiagramIsland lang={lang} />
          ),
          ApprovalMetricTimeline: () => (
            <ApprovalMetricTimelineIsland lang={lang} />
          ),
          AttackPathGraph: () => <AttackPathGraphIsland lang={lang} />,
          CmpTree: () => <CmpTreeIsland lang={lang} />,
          IdealSandboxDiagram: () => <IdealSandboxDiagramIsland lang={lang} />,
          KvCacheAnimator: () => <KvCacheAnimatorIsland lang={lang} />,
          KvMemoryCalculator: () => <KvMemoryCalculatorIsland lang={lang} />,
          McpExtensionMap: () => <McpExtensionMapIsland lang={lang} />,
          SetCoverPlayground: SetCoverPlaygroundIsland,
          img: ImageZoom,
          pre: CodeBlock,
          table: TableWrapper,
        }}
      />
    </article>
  );
}
