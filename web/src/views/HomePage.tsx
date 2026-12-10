import { css, cx } from "@/styled-system/css";

import {
  BookOpenIcon,
  CodeBracketIcon,
  PlayCircleIcon,
  UserIcon,
} from "@heroicons/react/24/outline";

import { type Dictionary, type Locale, getDictionary } from "@/lib/i18n";
import {
  type PageMetadata,
  SITE_NAME,
  buildAlternates,
  buildOpenGraph,
  buildTwitterCard,
} from "@/lib/seo";

const cardLinkStyle = css({
  display: "flex",
  alignItems: "center",
  gap: 4,
  px: 6,
  py: 5,
  rounded: "xl",
  bg: "bg.surface",
  borderWidth: 1,
  borderColor: "border.default",
  transition: "all",
  transitionDuration: "normal",
  _hover: {
    borderColor: "accent.primary",
    transform: "translateY(-2px)",
    shadow: "0 4px 20px rgba(14, 165, 233, 0.12)",
  },
});

const cardIconStyle = css({
  h: 6,
  w: 6,
  color: "accent.primary",
  flexShrink: 0,
});

export async function generateMetadata(locale: Locale): Promise<PageMetadata> {
  const dict = await getDictionary(locale);

  return {
    description: dict.meta.siteDescription,
    alternates: buildAlternates({
      canonicalLocale: locale,
      buildPath: (l) => `/${l}`,
    }),
    openGraph: buildOpenGraph({
      title: SITE_NAME,
      description: dict.meta.siteDescription,
      path: `/${locale}`,
      locale,
    }),
    twitter: buildTwitterCard({
      title: SITE_NAME,
      description: dict.meta.siteDescription,
    }),
  };
}

interface ViewProps {
  locale: Locale;
  dict: Dictionary;
}

export default function Home({ locale, dict }: ViewProps) {
  const cards = [
    {
      href: `/${locale}/techblog/1`,
      Icon: BookOpenIcon,
      title: dict.home.techBlog,
      sub: dict.home.techBlogSub,
    },
    {
      href: `/${locale}/gallery`,
      Icon: PlayCircleIcon,
      title: dict.home.gallery,
      sub: dict.home.gallerySub,
    },
    {
      href: `/${locale}/profile`,
      Icon: UserIcon,
      title: dict.home.profile,
      sub: dict.home.profileSub,
    },
    {
      href: `/${locale}/oss`,
      Icon: CodeBracketIcon,
      title: dict.home.oss,
      sub: dict.home.ossSub,
    },
  ];

  return (
    <div
      className={css({
        minH: "calc(100vh - 120px)",
        bg: "bg.page",
        display: "flex",
        justifyContent: "center",
        alignItems: "center",
        px: 6,
        py: 16,
      })}
    >
      <div
        className={css({
          maxW: "lg",
          w: "full",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          gap: 8,
        })}
      >
        {/* Name */}
        <div
          className={css({
            textAlign: "center",
            animation: "fadeInUp 0.6s ease-out",
          })}
        >
          <h1
            className={cx(
              css({
                fontSize: { base: "4xl", md: "5xl" },
                color: "accent.primary",
                fontWeight: "black",
                letterSpacing: "-0.02em",
                lineHeight: "1.1",
              }),
              "font-caveat",
            )}
          >
            illumination-k
          </h1>
          <p
            className={css({
              mt: 3,
              color: "text.secondary",
              fontSize: { base: "sm", md: "md" },
              lineHeight: "1.7",
            })}
          >
            {dict.home.subtitle}
          </p>
        </div>

        {/* Divider */}
        <div
          className={css({
            w: 12,
            h: "1px",
            bg: "border.default",
            animation: "fadeInUp 0.6s ease-out 0.1s both",
          })}
        />

        {/* Content Cards */}
        <nav
          className={css({
            display: "grid",
            gridTemplateColumns: "1fr",
            gap: 4,
            w: "full",
            mt: 2,
            animation: "fadeInUp 0.6s ease-out 0.2s both",
          })}
        >
          {cards.map(({ href, Icon, title, sub }) => (
            <a key={href} href={href} className={cardLinkStyle}>
              <Icon aria-hidden="true" className={cardIconStyle} />
              <div>
                <span
                  className={css({
                    fontWeight: "bold",
                    fontSize: "lg",
                    color: "text.primary",
                  })}
                >
                  {title}
                </span>
                <p
                  className={css({
                    color: "text.tertiary",
                    fontSize: "xs",
                    mt: 0.5,
                  })}
                >
                  {sub}
                </p>
              </div>
            </a>
          ))}
        </nav>
      </div>
    </div>
  );
}
