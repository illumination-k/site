import type { GalleryEntry } from "@/features/gallery/entries";
import { type Locale, getDictionary } from "@/lib/i18n";
import {
  type PageMetadata,
  buildAlternates,
  buildOpenGraph,
  buildTwitterCard,
} from "@/lib/seo";

export async function generateGalleryIndexMetadata(
  locale: Locale,
): Promise<PageMetadata> {
  const dict = await getDictionary(locale);
  const { title, description } = dict.gallery;
  return {
    title,
    description,
    alternates: buildAlternates({
      canonicalLocale: locale,
      buildPath: (l) => `/${l}/gallery`,
    }),
    openGraph: buildOpenGraph({
      title,
      description,
      path: `/${locale}/gallery`,
      locale,
    }),
    twitter: buildTwitterCard({ title, description }),
  };
}

/**
 * ギャラリー各ページのメタデータ。本文は `entry.contentLocale` の 1 言語だけで
 * 書かれているので、記事ページと同様に他の locale のコピーは本文の言語へ
 * canonical を向け、hreflang もその言語だけを広告する。
 */
export function generateGalleryEntryMetadata(
  entry: GalleryEntry,
): PageMetadata {
  const locale = entry.contentLocale;
  const title = entry.title[locale];
  const description = entry.summary[locale];
  const buildPath = (l: Locale) => `/${l}/gallery/${entry.slug}`;
  return {
    title,
    description,
    alternates: buildAlternates({
      canonicalLocale: locale,
      buildPath,
      availableLocales: [locale],
    }),
    openGraph: {
      ...buildOpenGraph({
        title,
        description,
        path: buildPath(locale),
        locale,
      }),
      type: "article",
      publishedTime: entry.createdAt,
      modifiedTime: entry.updatedAt,
      tags: [...entry.tags],
    },
    twitter: buildTwitterCard({ title, description }),
  };
}
