import type { Metadata, Viewport } from "next";
import { Mona_Sans } from "next/font/google";
import Link from "@/components/Link";
import FeedbackBox from "@/components/FeedbackBox";
import PageTransitions from "@/components/PageTransitions";
import NavProgress from "@/components/NavProgress";
import TiltEffects from "@/components/TiltEffects";
import SwipeGestures from "@/components/SwipeGestures";
import PressDown from "@/components/PressDown";
import HoverPreview from "@/components/HoverPreview";
import TouchTips from "@/components/TouchTips";
import CountUp from "@/components/CountUp";
import KeyboardShortcuts from "@/components/KeyboardShortcuts";
import HeaderScroll from "@/components/HeaderScroll";
import FirstVisitTour from "@/components/FirstVisitTour";
import UpdateToast from "@/components/UpdateToast";
import AccountButton from "@/components/AccountButton";
import BrandMark from "@/components/BrandMark";
import HapticTaps from "@/components/HapticTaps";
import MobileTabBar from "@/components/MobileTabBar";
import NavLinks from "@/components/NavLinks";
import SearchPalette from "@/components/SearchPalette";
import ErrorReporter from "@/components/ErrorReporter";
import VisitCounter from "@/components/VisitCounter";
import SettingsMenu from "@/components/SettingsMenu";
import DocTitle from "@/components/DocTitle";
import HeaderLanguage from "@/components/HeaderLanguage";
import { text } from "@/lib/content";
import { livePatch, searchPages } from "@/lib/highlights";
import { SETTINGS_SCRIPT } from "@/lib/settings";
import { LANG_SCRIPT } from "@/lib/i18n";
import { T } from "@/components/I18n";
import { SUPPORT_URL } from "@/lib/support";
import { THEME_COLORS, THEME_KEY } from "@/lib/theme";
import { navGroups, navItems } from "@/lib/tabs";
import "./globals.css";
import OfflineSupport from "@/components/OfflineSupport";
import SkipLink from "@/components/SkipLink";
import ViewMemory from "@/components/ViewMemory";
import { VIEW_SCRIPT } from "@/lib/url-state";
import BackToTop from "@/components/BackToTop";
import WheelScroll from "@/components/WheelScroll";

// Mona Sans for headlines, text and numbers; next/font serves it from deeparam.com.
const sans = Mona_Sans({ subsets: ["latin", "latin-ext", "vietnamese"], variable: "--font-sans" });

const DESCRIPTION = "ARAM Mayhem tier list, augment rankings and a teamfight simulator for the current patch.";
// Home's title in search results; other pages set their own with pageMeta.
const TITLE = "DeepARAM: ARAM Mayhem Tier List, Augments & Builds";

export const metadata: Metadata = {
  metadataBase: new URL("https://deeparam.com"),
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: "/" },
  applicationName: "DeepARAM",
  openGraph: { type: "website", siteName: "DeepARAM", title: TITLE, description: DESCRIPTION, url: "/", images: [{ url: "/og.png", width: 1200, height: 630, alt: "DeepARAM" }] },
  twitter: { card: "summary_large_image", title: TITLE, description: DESCRIPTION, images: ["/og.png"] },
};

// Tells search engines the site's name and logo, so results show "DeepARAM" with the Augment Hex icon.
// One object with an @graph, not a bare array: some Safari extensions read "@context" off the top level and throw on an array.
const STRUCTURED_DATA = JSON.stringify({
  "@context": "https://schema.org",
  "@graph": [
    { "@type": "WebSite", name: "DeepARAM", alternateName: ["Deep ARAM", "deeparam.com"], url: "https://deeparam.com/" },
    {
      "@type": "Organization",
      name: "DeepARAM",
      url: "https://deeparam.com/",
      logo: "https://deeparam.com/icons/app/icon-512.png",
      email: "admin@deeparam.com",
    },
  ],
});

export const viewport: Viewport = {
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: THEME_COLORS.light },
    { media: "(prefers-color-scheme: dark)", color: THEME_COLORS.dark },
  ],
};

// Phones and tablets on iOS or Android get the mobile layout (bottom tab bar, compact header).
// Desktop browsers keep the regular layout at any window size. iPadOS reports itself as a Mac,
// so a Mac with a touch screen counts as iOS. Runs before paint so the layout doesn't jump.
const DEVICE_SCRIPT = `try{var u=navigator.userAgent;if(/iPhone|iPad|iPod|Android/i.test(u)||(/Macintosh/.test(u)&&navigator.maxTouchPoints>1))document.documentElement.dataset.device="mobile"}catch(e){}` +
  // Inside the desktop app: its page script also keeps the platform in this origin's storage, which only the app's own
  // web view has, so the site marks itself as the app before it draws even if the script runs late (Nico 2026-12-06:
  // the app still showed "Get the app").
  `try{var a=localStorage.getItem("deeparam-app");if(a==="windows"||a==="linux")document.documentElement.dataset.app=a}catch(e){}` +
  // Scrollbars that always take room (Windows, and Linux and Mac when set that way) are marked so globals.css can
  // give them the theme's colours; overlay scrollbars (phones, a default Mac) are left as they are.
  `try{var h=document.documentElement,s=document.createElement("div");s.style.cssText="position:absolute;top:-99px;width:50px;height:50px;overflow:scroll";h.appendChild(s);if(s.offsetWidth-s.clientWidth>0&&h.dataset.device!=="mobile")h.dataset.scrollbars="classic";h.removeChild(s)}catch(e){}`;

// The header's Light / Dark choice, applied before paint so the page doesn't flash the other theme.
// New visitors start in dark mode; "system" follows the device.
const THEME_SCRIPT = `var t="dark";try{t=localStorage.getItem(${JSON.stringify(THEME_KEY)})||"dark"}catch(e){}if(t==="light"||t==="dark")document.documentElement.dataset.theme=t;`;

// The Ko-fi link Nico sets at /account/edit: a full ko-fi.com link or just the page name.
function kofiUrl() {
  const v = text("kofi").trim();
  if (!v) return "";
  const name = v.replace(/^(https?:\/\/)?(www\.)?ko-fi\.com\//i, "").replace(/[/?#].*$/, "");
  return /^[A-Za-z0-9_-]+$/.test(name) ? `https://ko-fi.com/${name}` : "";
}


export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const kofi = kofiUrl();
  return (
    <html lang="en" className={sans.variable} data-patch={livePatch() ?? undefined} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: DEVICE_SCRIPT + THEME_SCRIPT + SETTINGS_SCRIPT + VIEW_SCRIPT + LANG_SCRIPT }} />
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: STRUCTURED_DATA }} />
      </head>
      <body>
        <DocTitle />
        <ErrorReporter />
        <VisitCounter />
        <SkipLink />
        <header className="site-header">
          <div className="site-header-inner">
            <Link href="/" className="brand">
              <BrandMark />
              <span>
                <span className="brand-deep">Deep</span>
                <b>ARAM</b>
              </span>
            </Link>
            <NavLinks items={[{ href: "/", label: "Home" }, ...navItems()]} />
            <SearchPalette pages={searchPages()} />
            {kofi && (
              <a className="kofi-btn" href={kofi} target="_blank" rel="noreferrer" aria-label="Support DeepARAM on Ko-fi">
                <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M4 8h13v5a6 6 0 0 1-6 6H10a6 6 0 0 1-6-6V8z" />
                  <path d="M17 9h1.5a2.5 2.5 0 0 1 0 5H17" />
                  <path d="M10.5 15s-2.5-1.4-2.5-3a1.25 1.25 0 0 1 2.5-.4A1.25 1.25 0 0 1 13 12c0 1.6-2.5 3-2.5 3z" fill="currentColor" stroke="none" />
                </svg>
                <span>Ko-fi</span>
              </a>
            )}
            {/* The desktop app, in the header so it's easy to find (Nico 2026-11-30). Windows only, so phones don't show it. */}
            <Link className="app-btn" href="/download">
              <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M12 4v11m0 0-4.5-4.5M12 15l4.5-4.5M5 19h14" />
              </svg>
              <span>
                <T>Get the app</T>
              </span>
            </Link>
            <HeaderLanguage />
            <SettingsMenu />
            <AccountButton />
          </div>
        </header>
        {text("banner") && (
          <p className="site-banner">
            <T>{text("banner")}</T>
          </p>
        )}
        <main id="main" tabIndex={-1}>
          {children}
        </main>
        <footer className="site-footer">
          <FeedbackBox />
          <nav className="footer-links" aria-label="Site">
            <Link className="get-app" href="/download">
              <T>Desktop app</T>
            </Link>
            <Link href="/privacy">
              <T>Privacy</T>
            </Link>
            <Link href="/terms">
              <T>Terms</T>
            </Link>
            <Link href="/methodology">
              <T>Methodology</T>
            </Link>
            {SUPPORT_URL && (
              <a href={SUPPORT_URL} target="_blank" rel="noopener noreferrer">
                <T>Support DeepARAM</T>
              </a>
            )}
          </nav>
          <p className="footer-pitch">
            <T>DeepARAM is built just for ARAM Mayhem. Rankings come from data science, and the fight simulator helps check build order.</T>
          </p>
          <p>
            <T>{text("footer")}</T>
          </p>
        </footer>
        <PageTransitions />
        <NavProgress />
        <TiltEffects />
        <SwipeGestures />
        <HoverPreview />
        <TouchTips />
        <CountUp />
        <KeyboardShortcuts />
        <HeaderScroll />
        <WheelScroll />
        <FirstVisitTour />
        <UpdateToast />
        <OfflineSupport />
        <ViewMemory />
        <BackToTop />
        <HapticTaps />
        <PressDown />
        <MobileTabBar tabs={navGroups().map(({ href, label, group }) => ({ href, label, group }))} />
      </body>
    </html>
  );
}
