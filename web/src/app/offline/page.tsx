import type { Metadata } from "next";
import { T } from "@/components/I18n";
import Intro from "@/components/Intro";
import OfflinePages from "@/components/OfflinePages";

export const metadata: Metadata = { title: "Offline", robots: { index: false } };

export default function OfflinePage() {
  return (
    <>
      <Intro eyebrow={<T>Offline</T>} title={<T>You&apos;re offline.</T>}>
        <T>{"This page isn't saved on this device. These pages you opened recently still work without a connection."}</T>
      </Intro>
      <section className="card" data-accent="tier">
        <div className="card-head">
          <h2>
            <T>Saved on this device</T>
          </h2>
        </div>
        <OfflinePages />
      </section>
    </>
  );
}
