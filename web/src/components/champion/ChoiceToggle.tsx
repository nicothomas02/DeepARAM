"use client";

import { useState } from "react";
import { T } from "@/components/I18n";
import TipButton from "@/components/TipButton";

// The Special augment choices box's DeepScore | Most popular switch (Nico 2026-12-06: "show best option using
// DeepScore rather than most popular. Can add toggle for most popular"), styled like the build tabs' DeepBuild |
// Popular toggle. Both views are rendered on the server; the switch only shows one.
export default function ChoiceToggle({ deep, popular }: { deep: React.ReactNode; popular: React.ReactNode }) {
  const [pop, setPop] = useState(false);
  return (
    <>
      <div className="cp-path-toggle cp-choice-toggle" role="group" aria-label="DeepScore | Most popular">
        <TipButton named className={pop ? undefined : "on"} pressed={!pop} parts={[{ t: "The best by DeepScore: the most wins above the champion's usual in real games, among picks with enough games to trust." }]} onClick={() => setPop(false)}>
          DeepScore
        </TipButton>
        <TipButton named className={pop ? "on" : undefined} pressed={pop} parts={[{ t: "What most players pick." }]} onClick={() => setPop(true)}>
          <T ns="champions">Most popular</T>
        </TipButton>
      </div>
      <div className="cp-path" hidden={pop}>
        {deep}
      </div>
      <div className="cp-path" hidden={!pop}>
        {popular}
      </div>
    </>
  );
}
