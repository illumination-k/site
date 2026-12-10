import { css } from "@/styled-system/css";

import type { GalleryEntry } from "@/features/gallery/entries";
import type { Dictionary, Locale } from "@/lib/i18n";

interface ViewProps {
  locale: Locale;
  dict: Dictionary;
  entries: readonly GalleryEntry[];
}

export default function GalleryIndexPage({ locale, dict, entries }: ViewProps) {
  return (
    <div
      className={css({
        maxW: "5xl",
        mx: "auto",
        px: { base: 5, md: 8 },
        py: { base: 8, md: 12 },
      })}
    >
      <h1
        className={css({
          fontSize: { base: "2xl", md: "3xl" },
          fontWeight: "black",
          textAlign: "center",
          color: "text.primary",
          mb: 2,
        })}
      >
        {dict.gallery.title}
      </h1>
      <p
        className={css({
          textAlign: "center",
          color: "text.tertiary",
          fontSize: "sm",
          mb: { base: 8, md: 10 },
        })}
      >
        {dict.gallery.subtitle}
      </p>

      <ul
        className={css({
          display: "grid",
          gridTemplateColumns: { base: "1fr", md: "1fr 1fr" },
          gap: 5,
          listStyle: "none",
          p: 0,
          m: 0,
        })}
      >
        {entries.map((entry) => (
          <li key={entry.slug}>
            <a
              href={`/${locale}/gallery/${entry.slug}`}
              className={css({
                display: "flex",
                flexDirection: "column",
                gap: 3,
                h: "full",
                p: 6,
                rounded: "xl",
                bg: "bg.surface",
                borderWidth: 1,
                borderColor: "border.default",
                transition: "all",
                transitionDuration: "normal",
                _hover: {
                  borderColor: "accent.primary",
                  transform: "translateY(-2px)",
                  shadow: "0 4px 20px rgba(14, 165, 233, 0.12)",
                },
              })}
            >
              <h2
                className={css({
                  fontSize: "xl",
                  fontWeight: "bold",
                  color: "text.primary",
                })}
              >
                {entry.title[locale]}
              </h2>
              <p
                className={css({
                  fontSize: "sm",
                  color: "text.secondary",
                  lineHeight: "1.7",
                  flex: 1,
                })}
              >
                {entry.summary[locale]}
              </p>
              <ul
                className={css({
                  display: "flex",
                  flexWrap: "wrap",
                  gap: 1.5,
                  listStyle: "none",
                  p: 0,
                  m: 0,
                })}
              >
                {entry.tags.map((tag) => (
                  <li
                    key={tag}
                    className={css({
                      fontSize: "xs",
                      px: 2,
                      py: 0.5,
                      rounded: "full",
                      bg: "tag.bg",
                      color: "tag.text",
                    })}
                  >
                    {tag}
                  </li>
                ))}
              </ul>
            </a>
          </li>
        ))}
      </ul>
    </div>
  );
}
