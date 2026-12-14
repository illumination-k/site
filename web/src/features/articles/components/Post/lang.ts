/**
 * Language of an article's interactive components. Matches the `Locale`
 * values used by the routes and by `<html lang>` (see `lib/i18n/config`),
 * so no region-suffixed value ever reaches a component.
 */
export type Lang = "ja" | "en" | "es";

/** Normalize a BCP-47-ish value (`en-US`, `es-ES`, …) to a `Lang`. */
export function normalizeLang(value: string | null | undefined): Lang {
  const base = (value ?? "").split("-")[0].toLowerCase();
  return base === "en" || base === "es" ? base : "ja";
}
