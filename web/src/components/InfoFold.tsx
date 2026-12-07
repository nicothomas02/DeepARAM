import { T } from "@/components/I18n";

// A card's explainer behind a small (i) "How it works" line (sweep 2026-12-06: the item page's explainers ran 6 to 9
// lines on phones). A native disclosure, so it opens by tap, click or keyboard with no script.
export default function InfoFold({ children }: { children: React.ReactNode }) {
  return (
    <details className="info-fold">
      <summary>
        <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
          <path d="M8 7.2v4.6M8 4.4v.2M8 1.8a6.2 6.2 0 1 0 0 12.4A6.2 6.2 0 0 0 8 1.8z" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
        </svg>
        <T ns="sim-analysis">How it works</T>
      </summary>
      {children}
    </details>
  );
}
