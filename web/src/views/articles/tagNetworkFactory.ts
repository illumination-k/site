import type { TagNetworkData } from "@/features/articles/irepository";
import type BlogService from "@/features/articles/service";
import { type Locale, getDictionary, isLocale, localeToLang } from "@/lib/i18n";
import {
  type PageMetadata,
  buildAlternates,
  buildOpenGraph,
  buildTwitterCard,
} from "@/lib/seo";

interface Params {
  locale: string;
}

export interface TagNetworkViewProps {
  locale: Locale;
  prefix: string;
  heading: string;
  description: string;
  networkData: TagNetworkData;
}

/**
 * Tag co-occurrence network page. Every article prefix whose tag index links to
 * `${prefix}/tag/network` needs a route built from this factory, otherwise that
 * link resolves to a 404.
 */
export default class TagNetworkPageFactory {
  private blogService: BlogService;
  private prefix: string;

  constructor(prefix: string, blogService: BlogService) {
    this.prefix = prefix;
    this.blogService = blogService;
  }

  public createGenerateMetadataFn() {
    return async ({ locale: localeParam }: Params): Promise<PageMetadata> => {
      const locale: Locale = isLocale(localeParam) ? localeParam : "ja";
      const dict = await getDictionary(locale);

      const title = dict.meta.tagNetwork(this.prefix);
      const description = dict.meta.tagNetworkDescription(this.prefix);

      return {
        title,
        description,
        alternates: buildAlternates({
          canonicalLocale: locale,
          buildPath: (l) => `/${l}/${this.prefix}/tag/network`,
        }),
        openGraph: buildOpenGraph({
          title,
          description,
          path: `/${locale}/${this.prefix}/tag/network`,
          locale,
        }),
        twitter: buildTwitterCard({ title, description }),
      };
    };
  }

  public async loadPageProps({
    locale: localeParam,
  }: Params): Promise<TagNetworkViewProps> {
    const locale: Locale = isLocale(localeParam) ? localeParam : "ja";
    const [dict, networkData] = await Promise.all([
      getDictionary(locale),
      this.blogService.repo.tagNetwork(localeToLang(locale)),
    ]);

    return {
      locale,
      prefix: this.prefix,
      heading: dict.meta.tagNetwork(this.prefix),
      description: dict.meta.tagNetworkDescription(this.prefix),
      networkData,
    };
  }
}
