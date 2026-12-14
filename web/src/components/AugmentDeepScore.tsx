"use client";

import DeepScore from "./DeepScore";
import { T } from "./I18n";
import { useOwnerPoints } from "@/lib/owner-view";

// An augment page's DeepScore stat. Its hover's win-rate-point lead is for the signed-in owner only (lib/owner-view.ts);
// everyone else gets the badge without it. In the public pick rate view (lib/augment-policy.ts SHOW_AUGMENT_SCORES) the
// page passes no value: the owner's DeepScore arrives after sign-in and everyone else sees no DeepScore at all.
export default function AugmentDeepScore({ id, value, ...rest }: { id: number; value?: number } & Omit<Parameters<typeof DeepScore>[0], "edge" | "value">) {
  const owner = useOwnerPoints("augments", id);
  const shown = value ?? owner?.score ?? undefined;
  if (shown === undefined || shown === null) return null;
  return (
    <div>
      <b>
        <DeepScore {...rest} value={shown} edge={owner?.edge ?? undefined} />
      </b>
      <span>
        <T ns="augments">DeepScore</T>
      </span>
    </div>
  );
}
