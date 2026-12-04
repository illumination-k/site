import { paperStreamService } from "@/features/paperStream/constants";
import { blogService } from "@/features/techblog/constant";

import type BlogService from "./service";

/**
 * Article sections and the service backing each. The key is the URL segment
 * (`/[locale]/[section]/...`); every route under it is generated per section.
 */
export const articleSections = {
  techblog: blogService,
  paperstream: paperStreamService,
} as const satisfies Record<string, BlogService>;

export type ArticleSection = keyof typeof articleSections;

export const sectionNames = Object.keys(articleSections) as ArticleSection[];
