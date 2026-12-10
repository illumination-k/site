import { css, cx } from "@/styled-system/css";

declare global {
  interface Window {
    adsbygoogle: Record<string, unknown>[];
  }
}

interface AdsenseProps {
  className?: string;
}

/**
 * Every page is a full document load, so each slot only has to be pushed once,
 * right after its `<ins>` is parsed. Rendered statically: no hydration needed.
 */
const PUSH_SCRIPT =
  "try{(window.adsbygoogle=window.adsbygoogle||[]).push({})}catch(e){console.error(e)}";

export default function Adsense({ className }: AdsenseProps) {
  return (
    <div className={cx(css({ minWidth: "10/12" }), className)}>
      <ins
        className={cx(
          css({
            display: "block",
            textAlign: "center",
            // Off the canonical host BaseLayout skips the AdSense loader and
            // marks <html>; show the slot as an empty frame instead.
            "[data-ad-placeholder] &": {
              minHeight: "100px",
              border: "1px dashed",
              borderColor: "border.default",
              borderRadius: "md",
              color: "text.tertiary",
              fontSize: "sm",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              _before: { content: '"Ad"' },
            },
          }),
          "adsbygoogle",
        )}
        data-ad-client="ca-pub-3483824909024831"
        data-ad-slot="9343059166"
        data-ad-format="auto"
        data-full-width-responsive="true"
      ></ins>
      {import.meta.env.PROD ? (
        <script dangerouslySetInnerHTML={{ __html: PUSH_SCRIPT }} />
      ) : null}
    </div>
  );
}
