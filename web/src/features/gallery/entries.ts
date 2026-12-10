import type { Locale } from "@/lib/i18n";

/**
 * アルゴリズムギャラリーの登録簿。
 *
 * 各エントリの本文は `src/pages/[locale]/gallery/<slug>.astro` が持ち、
 * ここには一覧・メタデータ・サイトマップに必要な情報だけを置く。
 */
export interface GalleryEntry {
  slug: string;
  title: Record<Locale, string>;
  summary: Record<Locale, string>;
  tags: readonly string[];
  /** 本文が書かれている言語。他の locale のページはこの言語へ canonical を向ける。 */
  contentLocale: Locale;
  createdAt: string;
  updatedAt: string;
}

export const GALLERY_ENTRIES: readonly GalleryEntry[] = [
  {
    slug: "kv-cache",
    title: {
      ja: "KV キャッシュ",
      en: "KV Cache",
      es: "Caché KV",
    },
    summary: {
      ja: "Transformer の自己回帰デコードで、過去トークンの Key / Value を使い回して計算量を減らす仕組みをアニメーションで追う。",
      en: "How autoregressive Transformer decoding reuses past keys and values, animated step by step.",
      es: "Cómo la decodificación autorregresiva de un Transformer reutiliza claves y valores pasados, paso a paso.",
    },
    tags: ["Transformer", "LLM", "Attention", "Inference"],
    contentLocale: "ja",
    createdAt: "2026-12-10",
    updatedAt: "2026-12-10",
  },
];

export function findGalleryEntry(slug: string): GalleryEntry {
  const entry = GALLERY_ENTRIES.find((e) => e.slug === slug);
  if (!entry) throw new Error(`Unknown gallery entry: ${slug}`);
  return entry;
}
