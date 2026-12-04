import { css } from "@/styled-system/css";

import Pager from "@/features/articles/components/Pager";
import Tag from "@/features/articles/components/Tag";
import type BlogService from "@/features/articles/service";
import pager, { type PageInformation } from "@/features/articles/utils/pager";
import {
  type Locale,
  getDictionary,
  isLocale,
  localeToLang,
  locales,
} from "@/lib/i18n";
import {
  type PageMetadata,
  buildAlternates,
  buildOpenGraph,
  buildTwitterCard,
} from "@/lib/seo";

interface TagPagerParams {
  locale: string;
  tag: string;
  page: string;
}

export interface TagPagerViewProps {
  locale: Locale;
  prefix: string;
  tag: string;
  heading: string;
  pageInformation: PageInformation;
}

/** Paginated list of the posts carrying one tag. */
export function TagPagerView({
  locale,
  prefix,
  tag,
  heading,
  pageInformation,
}: TagPagerViewProps) {
  return (
    <div
      className={css({
        bg: "bg.page",
        display: "grid",
        gridTemplateColumns: "repeat(12, minmax(0, 1fr))",
      })}
    >
      <Pager
        className={css({
          gridColumnStart: "1",
          gridColumnEnd: "-1",
          lg: { gridColumnStart: "3", gridColumnEnd: "11" },
        })}
        prefix={`${locale}/${prefix}`}
        heading={heading}
        pageInformation={pageInformation}
        pageLinkGenerator={(page) => `/${locale}/${prefix}/tag/${tag}/${page}`}
      />
    </div>
  );
}

export interface TagTopViewProps {
  locale: Locale;
  prefix: string;
  heading: string;
  networkLabel: string;
  tags: string[];
}

/** Index of every tag, linking to the tag network. */
export function TagTopView({
  locale,
  prefix,
  heading,
  networkLabel,
  tags,
}: TagTopViewProps) {
  return (
    <div className={css({ p: 5 })}>
      <div
        className={css({
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          gap: 4,
          mb: 4,
        })}
      >
        <h1
          className={css({
            fontSize: { base: "xl", md: "2xl" },
            fontWeight: "bold",
            color: "text.primary",
          })}
        >
          {heading}
        </h1>
        <a
          href={`/${locale}/${prefix}/tag/network`}
          className={css({
            display: "inline-flex",
            alignItems: "center",
            gap: 1.5,
            px: 4,
            py: 2,
            borderRadius: "lg",
            fontSize: "sm",
            fontWeight: "medium",
            bg: "bg.surface",
            color: "accent.primary",
            border: "1px solid",
            borderColor: "border.default",
            transition: "all",
            transitionDuration: "fast",
            _hover: {
              bg: "accent.muted",
              borderColor: "accent.primary",
            },
          })}
        >
          {networkLabel}
        </a>
      </div>
      <div
        className={css({
          display: "flex",
          flexWrap: "wrap",
          gap: 3,
        })}
      >
        {tags.map((tag) => (
          <Tag
            key={tag}
            prefix={`${locale}/${prefix}`}
            tag={tag}
            className={css({})}
          />
        ))}
      </div>
    </div>
  );
}

export class TagPagerFactory {
  private blogService: BlogService;
  private prefix: string;

  constructor(prefix: string, blogService: BlogService) {
    this.prefix = prefix;
    this.blogService = blogService;
  }

  /**
   * Locales whose post count for `tag` reaches `page`. Mirrors
   * `createGenerateStaticParamsFn`, which skips locales with no tagged posts,
   * so hreflang never points at a page that was not exported.
   */
  private async localesWithTagPage(
    tag: string,
    page: number,
  ): Promise<Locale[]> {
    const results = await Promise.all(
      locales.map(async (locale) => {
        const posts = await this.blogService.repo.filterPosts(
          localeToLang(locale),
          tag,
        );
        return pager.getTotalPage(posts) >= page ? locale : null;
      }),
    );
    return results.filter((locale): locale is Locale => locale !== null);
  }

  public createGenerateMetadataFn() {
    return async (params: TagPagerParams): Promise<PageMetadata> => {
      const { tag, page, locale: localeParam } = params;
      const locale: Locale = isLocale(localeParam) ? localeParam : "ja";
      const dict = await getDictionary(locale);

      const title =
        page === "1"
          ? dict.meta.tagArticleList(tag)
          : dict.meta.tagArticleListPage(tag, page);
      const description = dict.meta.tagArticleListDescription(tag, page);

      return {
        title,
        description,
        alternates: buildAlternates({
          canonicalLocale: locale,
          buildPath: (l) => `/${l}/${this.prefix}/tag/${tag}/${page}`,
          availableLocales: await this.localesWithTagPage(tag, Number(page)),
        }),
        openGraph: buildOpenGraph({
          title,
          description,
          path: `/${locale}/${this.prefix}/tag/${tag}/${page}`,
          locale,
        }),
        twitter: buildTwitterCard({ title, description }),
      };
    };
  }

  public createGenerateStaticParamsFn(): () => Promise<TagPagerParams[]> {
    return async () => {
      const tags = await this.blogService.repo.tags();

      const nestedParams = await Promise.all(
        locales.flatMap((locale) => {
          const lang = localeToLang(locale);
          return [...tags].map(async (tag) => {
            const tagged_posts = await this.blogService.repo.filterPosts(
              lang,
              tag,
            );
            const totalPage = pager.getTotalPage(tagged_posts);
            return Array.from({ length: totalPage }, (_, i) => ({
              locale,
              tag,
              page: String(i + 1),
            }));
          });
        }),
      );

      return nestedParams.flat();
    };
  }

  public async loadPageProps(
    params: TagPagerParams,
  ): Promise<TagPagerViewProps> {
    const { tag } = params;
    const locale: Locale = isLocale(params.locale) ? params.locale : "ja";
    const page = Number(params.page);
    const lang = localeToLang(locale);
    const [posts, dict] = await Promise.all([
      this.blogService.repo.filterPosts(lang, tag),
      getDictionary(locale),
    ]);
    const pageInformation = pager.getPageInformation(
      posts.map((p) => p.meta),
      page,
    );
    const heading =
      page === 1
        ? dict.meta.tagArticleList(tag)
        : dict.meta.tagArticleListPage(tag, page);

    return { locale, prefix: this.prefix, tag, heading, pageInformation };
  }
}

export class TagTopPageFactory {
  private blogService: BlogService;
  private prefix: string;

  constructor(prefix: string, blogService: BlogService) {
    this.prefix = prefix;
    this.blogService = blogService;
  }

  public createGenerateMetadataFn() {
    return async ({
      locale: localeParam,
    }: {
      locale: string;
    }): Promise<PageMetadata> => {
      const locale: Locale = isLocale(localeParam) ? localeParam : "ja";
      const dict = await getDictionary(locale);

      const title = dict.meta.tagList(this.prefix);
      const description = dict.meta.tagListDescription(this.prefix);

      return {
        title,
        description,
        alternates: buildAlternates({
          canonicalLocale: locale,
          buildPath: (l) => `/${l}/${this.prefix}/tag`,
        }),
        openGraph: buildOpenGraph({
          title,
          description,
          path: `/${locale}/${this.prefix}/tag`,
          locale,
        }),
        twitter: buildTwitterCard({ title, description }),
      };
    };
  }

  public async loadPageProps({
    locale: localeParam,
  }: {
    locale: string;
  }): Promise<TagTopViewProps> {
    const locale: Locale = isLocale(localeParam) ? localeParam : "ja";
    const [tags, dict] = await Promise.all([
      this.blogService.repo.tags(),
      getDictionary(locale),
    ]);

    return {
      locale,
      prefix: this.prefix,
      heading: dict.meta.tagList(this.prefix),
      networkLabel: dict.meta.tagNetwork(this.prefix),
      tags,
    };
  }
}
