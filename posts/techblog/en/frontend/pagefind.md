---
uuid: ea7cfff1-676a-4f54-8cf0-2e66fd27ae2c
title: "Adding Full-Text Search to an Astro Blog with Pagefind"
description: "How to add Pagefind full-text search to an Astro blog on Cloudflare Pages, covering build setup, a React island UI, locale filtering, and CJK search in v1.5+."
category: "techblog"
lang: en
tags: ["astro", "frontend"]
created_at: 2024-09-23
updated_at: 2026-12-12
---

This post was originally published in 2024 for a Next.js static export setup and has been rewritten for the current stack and Pagefind releases.
Since then, this blog (`illumination-k.dev`) migrated from Next.js to Astro (PR #186), while continuing to run Pagefind in production on Cloudflare Pages.

## What is Pagefind?

Pagefind is a static full-text search library that runs directly in the browser.
The official documentation describes it as follows:

> Pagefind is a fully static search library that aims to perform well on large sites, while using as little of your users' bandwidth as possible, and without hosting any infrastructure. Pagefind runs after Hugo, Eleventy, Jekyll, Next, Astro, SvelteKit, or any other website framework. The installation process is always the same: Pagefind only requires a folder containing the built static files of your website, so in most cases no configuration is needed to get started.

:gh-meta[CloudCannon/pagefind] is built around WebAssembly, indexing generated HTML files at build time and running search in the browser with no dedicated search backend.
Because it only inspects the built static output directory, migrating the site itself from one framework to another barely affects the search setup.

## What Changed Since 2024

Both this site and Pagefind itself have evolved since the 2024 version of this article.
At the time of this rewrite, the latest release on npm is `1.6.0`, and this site runs `1.5.2`.

Pagefind `1.5.0` introduced several practical improvements:

- **CJK query segmentation**: The browser client now uses `Intl.Segmenter` to split Chinese, Japanese, and Korean queries into words, removing the biggest limitation from the 2024 post (having to separate Japanese words with spaces).
- **Component UI**: A new Web Components-based UI ("Component UI") was added as the recommended prebuilt UI. The legacy Default UI and Modular UI remain available and supported for now. This site uses neither prebuilt UI and keeps calling the JavaScript API directly from a custom React component.
- **Metadata searched by default**: Page titles and other metadata are now included in search automatically.
- **Web Worker execution and smaller chunks**: Search now runs inside a Web Worker, and index chunks are roughly 45% smaller.

In `1.6.0`, index-time segmentation in the extended build moved to ICU4X, bringing indexing behavior closer to browser-side query segmentation, alongside new options such as `--max-fragments`.

On the site side, keeping the Astro output directory set to `out/` meant the Pagefind integration survived the Next.js-to-Astro migration almost untouched.

## Implementation in Astro

### Matching the Next.js Output Directory

In `web/astro.config.mjs`, `outDir` is set to `"./out"` with `build.format: "file"`.

```js title=web/astro.config.mjs
import react from "@astrojs/react";
import { defineConfig } from "astro/config";

export default defineConfig({
  site: "https://illumination-k.dev",
  // Keep the same output layout the Next.js static export produced
  outDir: "./out",
  trailingSlash: "never",
  build: {
    format: "file",
  },
  integrations: [react()],
});
```

Keeping the same output layout as Next.js static export preserved both Cloudflare Pages routing and Pagefind's `--site out` target directory.

### Setup and npm Scripts

Install `pagefind` as a dev dependency.
This site uses [npm-run-all](https://www.npmjs.com/package/npm-run-all) as the task runner for running build scripts in sequence (kept in the repository root's dev dependencies).

```bash
pnpm add -D pagefind npm-run-all
```

Here are the scripts from `web/package.json`:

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

The structure is identical to the 2024 Next.js setup: `run-s` builds the site first and runs `pagefind --site out` right after. Only `build:next` changed to `build:astro`.

Without `--output-path`, Pagefind writes `pagefind.js` and the search index files into `out/pagefind/`.
Since Cloudflare Pages deploys `out/` directly, the browser can fetch `/pagefind/pagefind.js` in production.

To make `/pagefind/pagefind.js` available during local development (`astro dev`), run `dev-pagefind` after a build so the files are generated under `./public/pagefind`.
Ignore that directory in git, just as in the 2024 workflow:

```txt title=web/.gitignore
# pagefind
public/pagefind
```

## Implementing the Search Component

### Rendering a React Island from Astro

The search route (`web/src/pages/[locale]/search.astro`) mounts the React `Search` component with `client:only="react"`:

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

Because search results are rendered purely client-side by Pagefind, `client:only="react"` skips SSR and displays `<Loading slot="fallback" />` until the island mounts.
The page also sets `robots: { index: false, follow: true }` (`noindex`) so external search engines do not index empty search result pages.

### Inside the Search Component

Below is a streamlined excerpt of `web/src/views/search/Search.tsx` (with styling omitted):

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
          placeholder="Search articles..."
          onChange={(e) => setQuery(e.target.value)}
        />
        <button type="submit">Search</button>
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

Three details matter in practice:

#### Dynamic Import with `/* @vite-ignore */`

Because `/pagefind/pagefind.js` is generated after `astro build`, Vite must not attempt to resolve or bundle it at build time.
Switching from `/* webpackIgnore: true */` (Next.js) to `/* @vite-ignore */` with a variable URL keeps it as a runtime import.
If loading fails (for example, in dev before running `dev-pagefind`), it falls back to a mock returning `{ results: [] }`.

#### Result Validation with Zod

`pagefindResultSchema` validates each result returned by `r.data()`, stripping `.html` and lowercasing `url` while typing `excerpt`, `meta.title`, and `meta.image`.
Because Astro uses standard MPA navigation, plain `<a>` links replace Next.js `<Link>`.

#### Locale and Category Filtering

Pagefind builds a separate index per language based on the `lang` attribute, and in the browser it loads the index matching the search page's `lang`, so pages from other locales normally never appear in the results.
Even so, this site additionally filters results to URLs starting with `/${validLocale}/`, guaranteeing that only pages from the current locale are listed.
An optional `category` query parameter narrows matches further with `r.url.includes(category)`.

## Controlling What Gets Indexed

Pagefind lets you control which parts of your HTML are indexed via `data-pagefind-*` attributes.

In this site's article component (`web/src/features/articles/components/Post/index.tsx`), `data-pagefind-body` is placed on the `<article>` wrapper that encloses the whole article page:

```tsx title=web/src/features/articles/components/Post/index.tsx
export default function Post({
  meta,
  compiledMarkdown,
  dict,
}: PostProps) {
  return (
    <article data-pagefind-body>
      <h1>{meta.title}</h1>
      {/* The main region of the article page, including sidebars and related posts */}
      <article id="post-content">
        <PostHeader meta={meta} dict={dict} />
        <MdView compiledMarkdown={compiledMarkdown} />
        <PostFooter meta={meta} dict={dict} />
      </article>
    </article>
  );
}
```

`data-pagefind-body` explicitly marks the contents of an element as the region to index.
On this site the wrapper contains the title, sidebars such as the table of contents, the article body, and related posts, so what actually gets indexed is the main region of the article page as a whole, not the body text alone.

To exclude specific elements inside an indexed region, add `data-pagefind-ignore` (this site does not currently use it):

```html
<main data-pagefind-body>
  <h1>Article Title</h1>
  <p>This text will be indexed.</p>
  <aside data-pagefind-ignore>
    This section will be excluded from the search index.
  </aside>
</main>
```

See the official docs for additional indexing attributes:

- [Indexing - Configure the index](https://pagefind.app/docs/indexing/)

## Current State of Japanese Language Support

The biggest improvement since the 2024 article is Japanese search behavior.
According to the current [Multilingual search](https://pagefind.app/docs/multilingual/) documentation:

Pagefind detects each page's language from the HTML `lang` attribute and builds separate indexes per language.
Japanese (`ja`) ships with UI translations. Instead of stemming, Pagefind treats Japanese alongside Chinese and Thai as a "specialized language" where word segmentation is applied.

Segmentation for specialized languages is enabled only in Pagefind's extended release, which is the default when running via `npx pagefind` or installing the `pagefind` npm package.

When the 2024 article was written, Pagefind segmented text at index time but could not segment search queries in the browser, so searching in Japanese without spaces returned zero results.
That limitation is now gone. Since Pagefind `1.5.0`, the browser client uses `Intl.Segmenter` to segment CJK queries at search time, allowing natural Japanese queries without manual whitespace.
In `1.6.0`, index-time segmentation in the extended build also moved to ICU4X, aligning indexing and browser-side query segmentation even more closely.

- [Multilingual search](https://pagefind.app/docs/multilingual/)

## Conclusion

Migrating this blog from Next.js to Astro barely touched the Pagefind setup: keeping `outDir: "./out"` meant swapping `build:next` for `build:astro` and replacing `/* webpackIgnore: true */` with `/* @vite-ignore */` in the search island.
That decoupling from the site framework is a major advantage of static post-build indexing.

With CJK query segmentation added in `1.5.0`, the main limitation from 2024 is resolved as well, making Pagefind a practical, zero-infrastructure search solution for multilingual and Japanese static blogs hosted on Cloudflare Pages.
