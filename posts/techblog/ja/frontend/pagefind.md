---
uuid: ea7cfff1-676a-4f54-8cf0-2e66fd27ae2c
title: "PagefindをAstroブログに導入する: Next.jsから移行しても全文検索はそのまま使えた"
description: "静的サイト向け全文検索エンジンPagefindをAstroブログへ導入し、Cloudflare Pages上で運用する手順を解説します。Reactアイランドでの検索UI実装、ロケール絞り込み、1.5系で解消された日本語検索の制限まで現行実装をもとにまとめました。"
category: "techblog"
lang: ja
tags: ["astro", "frontend"]
created_at: 2024-09-23
updated_at: 2026-12-12
---

この記事は2024年にNext.jsの静的エクスポート前提で公開した内容を、現行スタックとPagefindの最新状況に合わせて全面的に書き直したものです。
このブログ（illumination-k.dev）はその後Next.jsからAstroへ移行しましたが（PR #186）、全文検索には引き続きPagefindをCloudflare Pages上で本番利用しています。

## Pagefindとは

Pagefindは、静的サイト向けに作られたブラウザ上で動作する全文検索ライブラリです。
公式ドキュメントでは次のように説明されています。

> Pagefind is a fully static search library that aims to perform well on large sites, while using as little of your users' bandwidth as possible, and without hosting any infrastructure. (...) The installation process is always the same: Pagefind only requires a folder containing the built static files of your website, so in most cases no configuration is needed to get started.

> Pagefindは、ユーザーの帯域幅を最小限に抑えながら大規模サイトでも高速に動作する、完全な静的検索ライブラリです。検索用のインフラを別途ホスティングする必要はなく、ビルド済みの静的ファイルが入ったディレクトリを指定するだけで、多くの場合は設定不要で始められます。

:gh-meta[CloudCannon/pagefind]はWebAssemblyベースで実装されており、HugoやNext.js、Astroといったフレームワークのビルド後にHTMLからインデックスを作り、ブラウザ側で検索します。
フレームワークに依存せず「出力されたHTMLディレクトリを後からインデックスする」設計のため、サイト本体を別のフレームワークへ移行しても検索基盤をそのまま流用しやすい点が強みです。

## 2024年版からの変更点

2024年の記事公開時から、このサイト側とPagefind本体の両方に大きな変化がありました。
執筆時点でnpmの最新版は1.6.0、このサイトで実際に動かしているのは1.5.2です。

特にPagefind 1.5.0では、実用面で有効な変更がいくつも入っています。

- ブラウザ側でのCJKクエリ分割（`Intl.Segmenter`による中国語・日本語・韓国語の単語分割）
- Web Componentsベースの新しい既製UI「Component UI」の追加
- タイトルなどのメタデータ検索のデフォルト有効化
- Web Workerでの検索処理と、約45%のインデックスチャンク縮小

なかでも大きいのが、CJKクエリ分割への対応です。
2024年版で最大の制約だった「日本語の検索時に空白区切りが必要」という制限が、これにより解消されました。
また、既製UIの推奨は新しいComponent UIへ移りましたが、従来のDefault UIやModular UIも当面はサポートされます。
なお、このサイトでは既製UIは使わず、JS APIを直接呼ぶ自前のReactコンポーネントを継続しています。

さらに1.6.0では、extended buildのインデックス時分割がICU4Xベースに移行し、ブラウザ側の分割結果との差が縮まっています。
`--max-fragments`オプションなども追加されました。

一方、サイト側のNext.jsからAstroへの移行では、静的出力先を従来と同じ`out/`に揃えたことで、Pagefindのビルド手順はほぼ手を加えずに移行できました。

## Astroへの実装

### 出力ディレクトリをNext.js時代と揃える

Astroのビルド設定（`web/astro.config.mjs`）では、`outDir`を`./out`にし、`build.format`を`"file"`にしています。

```js title=web/astro.config.mjs
import react from "@astrojs/react";
import { defineConfig } from "astro/config";

export default defineConfig({
  site: "https://illumination-k.dev",
  // Next.jsの静的エクスポートと同じ出力レイアウトを維持する
  outDir: "./out",
  trailingSlash: "never",
  build: {
    format: "file",
  },
  integrations: [react()],
});
```

この設定にしておくことで、Cloudflare Pages上のURL構成だけでなく、Pagefindから見たインデックス対象ディレクトリ（`out/`）もNext.js時代と同じまま維持できました。

### パッケージ導入とnpm scripts

`pagefind`を開発依存に追加します。
ビルドスクリプトを順番に実行するタスクランナーとして[npm-run-all](https://www.npmjs.com/package/npm-run-all)を使います（このサイトではリポジトリルートの開発依存に入れています）。

```bash
pnpm add -D pagefind npm-run-all
```

現行サイトの`web/package.json`のscriptsは次のようになっています。

```json title=web/package.json
{
  "scripts": {
    "build": "run-s build:astro build:pagefind",
    "build:astro": "astro build",
    "build:pagefind": "pagefind --site out",
    "dev": "astro dev",
    "dev-pagefind": "pagefind --site out --output-path ./public/pagefind"
  }
}
```

2024年のNext.js版と骨格はまったく同じで、`build:next`が`build:astro`に変わっただけです。

`pagefind --site out`を実行すると、`--output-path`を省略した場合は`out/pagefind/`配下に`pagefind.js`やインデックスファイル一式が出力されます。
Cloudflare Pagesには`out/`をそのままデプロイするため、本番環境では`/pagefind/pagefind.js`として配信されます。

ローカル開発時（`astro dev`）にも`/pagefind/pagefind.js`を読み込めるよう、一度ビルドしたあとに`dev-pagefind`を実行して`./public/pagefind`へ出力する運用にしています。
この開発用生成物はリポジトリに含める必要がないため、2024年版と同じく`.gitignore`へ追加しておきます。

```txt title=web/.gitignore
# pagefind
public/pagefind
```

## 検索コンポーネントの実装

### AstroページからReactアイランドとして描画する

検索ページ（`web/src/pages/[locale]/search.astro`）では、検索用のReactコンポーネント`Search`を`client:only="react"`で描画しています。

```astro title=web/src/pages/[locale]/search.astro
---
import Loading from "@/components/Loading";
import BaseLayout from "@/layouts/BaseLayout.astro";
import { type Locale, getDictionary } from "@/lib/i18n";
import type { PageMetadata } from "@/lib/seo";
import { localeStaticPaths } from "@/lib/staticPaths";
import Search from "@/views/search/Search";

export const getStaticPaths = localeStaticPaths;

const locale = Astro.params.locale as Locale;
const dict = await getDictionary(locale);

const metadata: PageMetadata = {
  title: dict.meta.search,
  description: dict.meta.searchDescription,
  robots: { index: false, follow: true },
};
---

<BaseLayout locale={locale} metadata={metadata}>
  <Search client:only="react" locale={locale}>
    <Loading slot="fallback" />
  </Search>
</BaseLayout>
```

検索結果の描画はクライアントサイドのPagefindに依存するため、SSRを行わず`client:only="react"`とし、読み込み中は`slot="fallback"`のローディング表示を出しています。
また、検索結果ページ自体は外部検索エンジンにインデックスさせる意味がないため、`robots: { index: false, follow: true }`で`noindex`を指定しています。

### 検索コンポーネントの要点

`web/src/views/search/Search.tsx`の実装から、Pagefind連携の要点を抜粋したものが次のコードです（スタイリングの記述は省略しています）。

```tsx title=web/src/views/search/Search.tsx
import React, { useCallback, useEffect, useState } from "react";
import { z } from "zod";
import Loading from "@/components/Loading";
import { type Locale, isLocale } from "@/lib/i18n";

const searchParamsSchema = z.object({
  q: z.string().nullable(),
  category: z
    .string()
    .nullable()
    .transform((category) => category?.toLowerCase()),
});

const pagefindResultSchema = z.object({
  url: z.string().transform((url) => url.replace(".html", "").toLowerCase()),
  excerpt: z.string(),
  meta: z.object({
    title: z.string().optional(),
    image: z.string().optional(),
  }),
});

type PagefindResult = z.infer<typeof pagefindResultSchema>;

declare global {
  interface Window {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    pagefind: any;
  }
}

export default function Search({ locale }: { locale: string }) {
  const [loading, setLoading] = useState(false);
  const [rawSearchParams] = useState(
    () => new URLSearchParams(window.location.search),
  );
  const [results, setResults] = useState<PagefindResult[]>([]);

  const validLocale: Locale = isLocale(locale) ? locale : "ja";

  const { q, category } = searchParamsSchema.parse({
    q: rawSearchParams.get("q"),
    category: rawSearchParams.get("category"),
  });

  const [query, setQuery] = useState(q ?? "");

  const handleSearch = useCallback(
    async ({ q, category }: { q: string; category?: string }) => {
      if (!window.pagefind) {
        return;
      }

      const search = await window.pagefind.search(q);
      const data = await Promise.all(
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        search.results.map((r: any) => r.data()),
      );

      setResults(
        z
          .array(pagefindResultSchema)
          .parse(data)
          .filter((r) => {
            if (!r.url.startsWith(`/${validLocale}/`)) {
              return false;
            }
            if (category) {
              return r.url.includes(category);
            }
            return true;
          }),
      );
    },
    [validLocale],
  );

  useEffect(() => {
    async function loadPagefind() {
      if (typeof window.pagefind === "undefined") {
        try {
          const pagefindUrl = "/pagefind/pagefind.js";
          window.pagefind = await import(/* @vite-ignore */ pagefindUrl);
        } catch (e) {
          console.error(e);
          window.pagefind = { search: () => ({ results: [] }) };
        }
      }
    }

    setLoading(true);
    loadPagefind()
      .then(async () => {
        if (q) {
          await handleSearch({ q, category });
        }
      })
      .catch((e) => {
        console.error(e);
      })
      .finally(() => setLoading(false));
  }, [handleSearch, q, category]);

  return (
    <div>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          setLoading(true);
          handleSearch({ q: query, category })
            .catch((e) => console.error(e))
            .finally(() => setLoading(false));
        }}
      >
        <input
          type="text"
          value={query}
          placeholder="記事を検索..."
          onChange={(e) => setQuery(e.target.value)}
        />
        <button type="submit">検索</button>
      </form>

      {loading && <Loading />}
      {results.map((result) => (
        <div key={result.url}>
          <h2>
            <a href={result.url}>{result.meta.title ?? "Untitled"}</a>
          </h2>
          <div dangerouslySetInnerHTML={{ __html: result.excerpt }} />
        </div>
      ))}
    </div>
  );
}
```

実装上のポイントは次の3つです。

#### `/* @vite-ignore */`を付けた動的import

`/pagefind/pagefind.js`はAstroのビルド後に生成されるため、バンドラがビルド時に解決しようとすると失敗します。
Next.js時代の`/* webpackIgnore: true */`から`/* @vite-ignore */`へ変え、変数経由のURLで動的importしています。
開発環境でまだインデックスを生成していない場合などに備え、読み込みに失敗したら空配列を返すモックへフォールバックします。

#### zodによる結果の検証と正規化

`r.data()`の戻り値を`pagefindResultSchema`で検証しています。
`url`は`.html`を取り除いて小文字化し、`excerpt`や`meta.title`、`meta.image`とあわせて型安全に扱います。
なおAstroはMPAなので、結果リンクはNext.jsの`<Link>`ではなく通常の`<a>`タグで十分です。

#### 多言語サイト特有のロケール絞り込み

Pagefindは`lang`属性をもとに言語ごとにインデックスを分けており、ブラウザ側でも検索ページの`lang`に対応するインデックスを読み込むため、通常は他のロケールのページが混ざることはありません。
それでもこのサイトでは、結果URLが現在のロケールのプレフィックス（`/${validLocale}/`）で始まるものだけに絞り込む処理を入れ、現在のロケールのページだけが表示されることを保証しています。
さらにクエリパラメータに`category`がある場合は、URLにその文字列を含むかどうかでも絞り込みます。

## インデックス範囲の指定

PagefindはHTML属性`data-pagefind-*`を使ってインデックス対象を制御できます。

現行サイトの記事コンポーネント（`web/src/features/articles/components/Post/index.tsx`）では、記事ページ全体を囲む`<article>`要素に`data-pagefind-body`を付与しています。

```tsx title=web/src/features/articles/components/Post/index.tsx
export default function Post({
  meta,
  compiledMarkdown,
  dict,
}: PostProps) {
  return (
    <article data-pagefind-body>
      <h1>{meta.title}</h1>
      {/* サイドバーや関連記事を含む、記事ページの主要部分 */}
      <article id="post-content">
        <PostHeader meta={meta} dict={dict} />
        <MdView compiledMarkdown={compiledMarkdown} />
        <PostFooter meta={meta} dict={dict} />
      </article>
    </article>
  );
}
```

`data-pagefind-body`は、その要素の中身をインデックス対象として明示する属性です。
このサイトのラッパーにはタイトルや目次などのサイドバー、記事本文、関連記事がすべて含まれるため、実際にインデックスされるのは本文だけでなく記事ページの主要部分全体になります。

反対に、インデックス対象領域の一部だけを除外したい場合は`data-pagefind-ignore`を要素に付与します（現時点ではこのサイトで使っていません）。

```html
<main data-pagefind-body>
  <h1>記事タイトル</h1>
  <p>ここは検索対象になります。</p>
  <aside data-pagefind-ignore>
    ここは検索インデックスから除外されます。
  </aside>
</main>
```

属性の詳細は公式ドキュメントを参照してください。

- [Indexing - Configure the index](https://pagefind.app/docs/indexing/)

## 日本語対応の現状

2024年版の記事と比べてもっとも大きく改善されたのが、日本語検索の扱いです。
現行の公式ドキュメント（[Multilingual search](https://pagefind.app/docs/multilingual/)）の仕様を踏まえて整理します。

PagefindはHTMLの`lang`属性から言語を自動判定し、言語ごとにインデックスを分割して生成します。
日本語（`ja`）にはUI翻訳が用意されており、語幹処理（ステミング）の対象にはならない代わりに、中国語やタイ語と並ぶ「specialized languages」として単語分割（セグメンテーション）が適用されます。

このspecialized languages向けの単語分割は、Pagefindのextended releaseでのみ有効です。
`npx pagefind`やnpmパッケージとして導入して実行する場合は、extended releaseがデフォルトで使われます。

2024年版を書いた時点では、インデックス作成時の単語分割には対応していたものの、ブラウザ側での検索クエリ分割には未対応でした。
そのため「空白で区切らずに日本語を入力すると検索結果が0件になる」という実用上の大きな制約がありました。

現行版ではこの制約が解消されています。
1.5.0でブラウザ側に`Intl.Segmenter`を用いたCJKクエリ分割が入り、空白を入れない自然な日本語クエリでもそのまま検索できるようになりました。
さらに1.6.0ではextended buildのインデックス時分割もICU4Xベースへ切り替わり、インデックス時と検索時の分割結果がより近づいています。

- [Multilingual search](https://pagefind.app/docs/multilingual/)

## まとめ

このブログをNext.jsからAstroへ移行した際も、出力ディレクトリを`out/`に揃えておいたおかげで、Pagefind周りはビルドスクリプト名と`/* @vite-ignore */`の指定を変えただけでそのまま動き続けました。
静的ファイルだけを入力に取るアーキテクチャの身軽さを、移行を通じてあらためて実感しています。

さらに1.5系以降で日本語クエリの分割に対応したことで、2024年時点のネックだった検索体験の制約も解消されました。
Cloudflare Pagesのような静的ホスティング環境で日本語技術ブログを運用するうえで、外部インフラを増やさずに導入できる実用的な選択肢になっています。
