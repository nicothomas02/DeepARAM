"use client";

import dynamic from "next/dynamic";
import { useEffect } from "react";
import { useT } from "@/components/I18n";
import Skeleton from "@/components/Skeleton";
import { loadBoards } from "@/lib/sim-leaderboards-pack";

function Loading() {
  const t = useT("tables");
  return <Skeleton rows={10} label={t("Simulator leaderboards")} />;
}

const Tab = dynamic(() => import("@/components/SimLeaderboards").then((m) => m.SimLeaderboardsTab), { ssr: false, loading: Loading });

// The Simulator's Leaderboards tab, its code loaded only when the tab opens (a lazy SubTabs tab mounts then), with its
// data fetched at the same time rather than after the code arrives.
export default function SimLeaderboardsLazy() {
  useEffect(() => {
    loadBoards().catch(() => {});
  }, []);
  return <Tab />;
}
