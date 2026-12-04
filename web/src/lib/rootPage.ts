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
 * The site is a static export, so there is no server to issue a 3xx. Instead
 * `pages/index.astro` renders a real document that says where the content
 * lives: a canonical pointing at the default locale, hreflang for every
 * locale, and a zero-delay meta refresh (plus a plain link) to move visitors
 * along. Crawlers fetching `https://illumination-k.dev/` get a titled,
 * described page instead of an empty shell.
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
