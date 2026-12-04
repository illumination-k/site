import { css } from "@/styled-system/css";

import Pager from "@/features/articles/components/Pager";
import type BlogService from "@/features/articles/service";
import pager from "@/features/articles/utils/pager";
import type { PageInformation } from "@/features/articles/utils/pager";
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

interface Params {
  locale: string;
  page: string;
}

export interface PagerViewProps {
  locale: Locale;
  prefix: string;
  heading: string;
  pageInformation: PageInformation;
}

/** Paginated article list, e.g. `/ja/techblog/2`. */
export function PagerView({
  locale,
  prefix,
  heading,
  pageInformation,
}: PagerViewProps) {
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
        pageLinkGenerator={(page) => `/${locale}/${prefix}/${page}`}
      />
    </div>
  );
}

export default class PagerFactory {
  private blogService: BlogService;
  private prefix: string;

  constructor(prefix: string, blogService: BlogService) {
    this.prefix = prefix;
    this.blogService = blogService;
  }

  /**
   * Locales whose post count reaches `page`. Mirrors
   * `createGenerateStaticParamsFn` so hreflang never points at a page that was
   * not exported (e.g. `/es/techblog/3` when es only has one page of posts).
   */
  private async localesWithPage(page: number): Promise<Locale[]> {
    const results = await Promise.all(
      locales.map(async (locale) => {
        const posts = await this.blogService.repo.filterPosts(
          localeToLang(locale),
        );
        const totalPage = Math.max(1, pager.getTotalPage(posts));
        return totalPage >= page ? locale : null;
      }),
    );
    return results.filter((locale): locale is Locale => locale !== null);
  }

  public createGenerateMetadataFn() {
    return async (params: Params): Promise<PageMetadata> => {
      const { page, locale: localeParam } = params;
      const locale: Locale = isLocale(localeParam) ? localeParam : "ja";
      const dict = await getDictionary(locale);

      const title =
        page === "1"
          ? dict.meta.articleList(this.prefix)
          : dict.meta.articleListPage(this.prefix, page);
      const description = dict.meta.articleListDescription(this.prefix, page);

      return {
        title,
        description,
        alternates: buildAlternates({
          canonicalLocale: locale,
          buildPath: (l) => `/${l}/${this.prefix}/${page}`,
          availableLocales: await this.localesWithPage(Number(page)),
        }),
        openGraph: buildOpenGraph({
          title,
          description,
          path: `/${locale}/${this.prefix}/${page}`,
          locale,
        }),
        twitter: buildTwitterCard({ title, description }),
      };
    };
  }

  public createGenerateStaticParamsFn(): () => Promise<
    { locale: string; page: string }[]
  > {
    return async () => {
      const results = await Promise.all(
        locales.map(async (locale) => {
          const lang = localeToLang(locale);
          const posts = await this.blogService.repo.filterPosts(lang);
          const totalPage = Math.max(1, pager.getTotalPage(posts));
          return Array.from({ length: totalPage }, (_, i) => ({
            locale,
            page: String(i + 1),
          }));
        }),
      );
      return results.flat();
    };
  }

  public async loadPageProps(params: Params): Promise<PagerViewProps> {
    const locale: Locale = isLocale(params.locale) ? params.locale : "ja";
    const page = Number(params.page);
    const lang = localeToLang(locale);
    const [posts, dict] = await Promise.all([
      this.blogService.repo.filterPosts(lang),
      getDictionary(locale),
    ]);
    const pageInformation = pager.getPageInformation(
      posts.map((p) => p.meta),
      page,
    );
    const heading =
      page === 1
        ? dict.meta.articleList(this.prefix)
        : dict.meta.articleListPage(this.prefix, page);

    return { locale, prefix: this.prefix, heading, pageInformation };
  }
}
