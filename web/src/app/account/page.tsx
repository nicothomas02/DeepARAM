import type { Metadata } from "next";
import AccountPanel, { AccountTitle, SignedInOnly } from "@/components/AccountPanel";
import KitchenSubmissions from "@/components/KitchenSubmissions";
import { T } from "@/components/I18n";
import Intro from "@/components/Intro";
import MyStatsSection from "@/components/MyStatsSection";
import { pageMeta } from "@/lib/meta";

export const metadata: Metadata = {
  ...pageMeta("/account", "Your account", "Sign in or create a DeepARAM account so your settings follow you to every device."),
  robots: { index: false, follow: true },
};

export default function AccountPage() {
  return (
    <>
      <Intro eyebrow={<T ns="account">Account</T>} title={<AccountTitle />}>
        <T ns="account">Sign in to keep your settings on every device, and connect the Riot account you play on.</T>
      </Intro>
      {/* One page for your stats (Nico 2026-12-04): My Stats leads, right under the welcome line; the Kitchen builds you
          sent follow, then the Riot account and the folded settings. The owner's tools (messages, Simulator accuracy)
          moved to the owner page, /account/edit. */}
      <AccountPanel>
        <MyStatsSection />
        <SignedInOnly>
          <KitchenSubmissions />
        </SignedInOnly>
        <SignedInOnly owner>
          <p className="acct-hint">
            <a className="inline-link" href="/account/edit">
              <T ns="account">Owner tools: messages, Simulator accuracy and site text →</T>
            </a>
          </p>
        </SignedInOnly>
      </AccountPanel>
    </>
  );
}
