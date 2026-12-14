import type { Metadata } from "next";
import Link from "@/components/Link";
import AdminEditor from "@/components/AdminEditor";
import ContactMessages from "@/components/ContactMessages";
import SimAccuracy, { type AccuracyFile } from "@/components/SimAccuracy";
import { readRepoJson } from "@/lib/repo-data";
import Intro from "@/components/Intro";
import { isAdmin } from "@/lib/admin-session";
import { FIELDS } from "@/lib/content";

// The owner page, for the signed-in site owner (lib/accounts.ts): visitor messages, the Simulator's accuracy check and
// the site text editor (moved here from /account 2026-12-04, so that page is just stats). Saving is checked again on
// the server.
export const metadata: Metadata = { title: "Edit site · DeepARAM", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

export default async function EditPage() {
  if (!(await isAdmin())) {
    return (
      <Intro eyebrow="Owner" title="Sign in first.">
        Only the site owner&apos;s account can edit the site.{" "}
        <Link className="inline-link" href="/account">
          Sign in
        </Link>
        , then come back here.
      </Intro>
    );
  }
  const accuracy = readRepoJson<AccuracyFile>("simulator/analysis/accuracy-weekly.json");
  return (
    <>
      <Intro eyebrow="Owner" title="Owner tools.">
        Visitor messages, the Simulator&apos;s accuracy check and the site text. Text changes show in about a minute.
      </Intro>
      <ContactMessages />
      <SimAccuracy points={accuracy?.points ?? []} disagreements={accuracy?.disagreements} ready={accuracy?.ready} />
      <AdminEditor fields={FIELDS} />
    </>
  );
}
