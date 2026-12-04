// import Adsense from "@/components/Adsense";

import { css } from "@/styled-system/css";
import { flex } from "@/styled-system/patterns";

import { ChevronLeftIcon, ChevronRightIcon } from "@heroicons/react/24/outline";

import PostCard from "./PostCard";
import type { PageInformation } from "../utils/pager";

type pageItem = number | "...";

interface PaginationProps {
  curPage: number;
  pages: number[];
  pageLinkGenerator: (page: number) => string;
}

function Pagination({ curPage, pages, pageLinkGenerator }: PaginationProps) {
  let pageItems: pageItem[];
  const pageCount = pages.length;

  if (pageCount <= 10) {
    pageItems = pages;
  } else {
    if (curPage < 4) {
      pageItems = [1, 2, 3, 4, 5, "...", pageCount];
    } else if (curPage > pageCount - 4) {
      pageItems = [
        1,
        "...",
        pageCount - 3,
        pageCount - 2,
        pageCount - 1,
        pageCount,
      ];
    } else {
      pageItems = [
        1,
        "...",
        curPage - 1,
        curPage,
        curPage + 1,
        "...",
        pageCount,
      ];
    }
  }

  return (
    <nav
      className={flex({
        gap: 4,
        alignItems: "center",
        justifyContent: "center",
        py: 4,
      })}
    >
      {curPage !== 1 ? (
        <a href={pageLinkGenerator(curPage - 1)}>
          <ChevronLeftIcon
            className={css({
              h: 6,
              w: 6,
              color: "text.tertiary",
              _hover: { color: "accent.primary" },
            })}
          />
        </a>
      ) : (
        <ChevronLeftIcon
          className={css({ h: 6, w: 6, color: "text.tertiary" })}
        />
      )}
      <div className={flex({ gap: 2, alignItems: "center" })}>
        {pageItems.map((pageItem, i) => {
          if (pageItem === "...") {
            return (
              <span key={i} className={css({ color: "text.tertiary" })}>
                {pageItem}
              </span>
            );
          } else {
            return (
              <a
                key={i}
                className={css(
                  {
                    alignItems: "baseline",
                    color: "text.secondary",
                    _hover: { color: "accent.primary" },
                    fontSize: "2xl",
                    fontFamily: "mono",
                    fontWeight: "thin",
                    transition: "colors",
                    transitionDuration: "fast",
                  },
                  pageItem === curPage
                    ? { color: "accent.primary", fontWeight: "bold" }
                    : {},
                )}
                href={pageLinkGenerator(pageItem)}
              >
                {pageItem}
              </a>
            );
          }
        })}
      </div>

      {curPage !== pageCount ? (
        <a href={pageLinkGenerator(curPage + 1)}>
          <ChevronRightIcon
            className={css({
              h: 6,
              w: 6,
              color: "text.tertiary",
              _hover: { color: "accent.primary" },
            })}
          />
        </a>
      ) : (
        <ChevronRightIcon
          className={css({ h: 6, w: 6, color: "text.tertiary" })}
        />
      )}
    </nav>
  );
}

interface PagerProps {
  prefix: string;
  /**
   * Page heading. Rendered as the `<h1>`: the cards below are `<h2>`, so
   * without it a listing page has no top-level heading at all.
   */
  heading: string;
  pageInformation: PageInformation;
  pageLinkGenerator: (page: number) => string;
  className?: string;
}

export default function Pager({
  prefix,
  heading,
  pageInformation,
  pageLinkGenerator,
  className,
}: PagerProps) {
  const { pagePostMetas, curPage, pages } = pageInformation;

  return (
    <div className={className}>
      <h1
        className={css({
          fontSize: { base: "xl", md: "2xl" },
          fontWeight: "bold",
          color: "text.primary",
          px: 4,
          pt: 5,
          pb: 2,
        })}
      >
        {heading}
      </h1>
      {pagePostMetas.map((meta, i) => (
        <PostCard prefix={prefix} meta={meta} key={i} />
      ))}
      <Pagination
        curPage={curPage}
        pages={pages}
        pageLinkGenerator={pageLinkGenerator}
      />
    </div>
  );
}
