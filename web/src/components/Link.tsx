"use client";

import NextLink from "next/link";
import { useRouter } from "next/navigation";
import type { ComponentProps } from "react";

// The site's link (use it instead of next/link; eslint enforces it). A plain next/link loads its page's data as
// soon as it scrolls into view, and every one of those loads runs the Cloudflare Worker: a page view cost 8 to 30
// Worker requests (measured 2026-12-11: the header, footer and tab bar links alone were 7 on every page), and the
// free plan's 100,000 a day ran out. This one gets the page ready only when the link is pointed at, touched or
// focused, which is still well before the click. Pass prefetch to opt back in for one link.
export default function Link({ href, prefetch, onMouseEnter, onTouchStart, onFocus, ...rest }: ComponentProps<typeof NextLink>) {
  const router = useRouter();
  const warm = () => {
    if (prefetch === undefined && typeof href === "string" && href.startsWith("/") && !href.startsWith("//")) router.prefetch(href);
  };
  return (
    <NextLink
      href={href}
      prefetch={prefetch ?? false}
      onMouseEnter={(e) => {
        warm();
        onMouseEnter?.(e);
      }}
      onTouchStart={(e) => {
        warm();
        onTouchStart?.(e);
      }}
      onFocus={(e) => {
        warm();
        onFocus?.(e);
      }}
      {...rest}
    />
  );
}
