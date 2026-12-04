import { type Locale, locales } from "@/lib/i18n";

/** `getStaticPaths` result for a route that exists once per locale. */
export function localeStaticPaths(): { params: { locale: Locale } }[] {
  return locales.map((locale) => ({ params: { locale } }));
}
