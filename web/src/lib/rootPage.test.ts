import { expect, test } from "vitest";

import { DEFAULT_LOCALE_PATH, rootMetadata } from "./rootPage";

test("root page points visitors at the default locale", () => {
  expect(DEFAULT_LOCALE_PATH).toBe("/ja");
  expect(rootMetadata.title).toEqual({ absolute: "illumination-k.dev" });
});

test("root page canonicalises to the default locale homepage", () => {
  expect(rootMetadata.alternates?.canonical).toBe(
    "https://illumination-k.dev/ja",
  );
  expect(rootMetadata.alternates?.languages).toEqual({
    ja: "https://illumination-k.dev/ja",
    en: "https://illumination-k.dev/en",
    es: "https://illumination-k.dev/es",
    "x-default": "https://illumination-k.dev/ja",
  });
});
