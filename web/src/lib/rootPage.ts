import { defaultLocale, locales } from "@/lib/i18n";
import {
  type PageMetadata,
  SITE_NAME,
  absoluteUrl,
  buildOpenGraph,
  buildTwitterCard,
} from "@/lib/seo";

/**
 * Entry page for the bare origin.
 *
 * In production Cloudflare Pages answers `/` with a 302 to the default locale
 * (`public/_redirects`), so visitors never see a page here. Where `_redirects`
 * is not applied (e.g. `serve out`), `pages/index.astro` is the fallback: a
 * real document with a canonical pointing at the default locale, hreflang for
 * every locale, and a zero-delay meta refresh (plus a plain link).
 */
export const DEFAULT_LOCALE_PATH = `/${defaultLocale}`;

const DESCRIPTION = "Software Engineer / Bioinformatics";

export const rootMetadata: PageMetadata = {
  title: { absolute: SITE_NAME },
  description: DESCRIPTION,
  // The origin is the URL most inbound links point at, so it needs a social
  // preview of its own: this page is outside `[locale]`, so it inherits
  // nothing from the locale layout.
  openGraph: buildOpenGraph({
    title: SITE_NAME,
    description: DESCRIPTION,
    path: DEFAULT_LOCALE_PATH,
    locale: defaultLocale,
  }),
  twitter: buildTwitterCard({ title: SITE_NAME, description: DESCRIPTION }),
  alternates: {
    // The origin is not a page in its own right — it is an alias of the default
    // locale homepage, so hand all of its signals to that URL.
    canonical: absoluteUrl(DEFAULT_LOCALE_PATH),
    languages: {
      ...Object.fromEntries(locales.map((l) => [l, absoluteUrl(`/${l}`)])),
      "x-default": absoluteUrl(DEFAULT_LOCALE_PATH),
    },
  },
};
