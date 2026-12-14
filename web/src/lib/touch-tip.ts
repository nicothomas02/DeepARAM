// Touch screens have no hover, so every hover tip on the site also opens by touch (components/TouchTips.tsx):
// one shared bubble, one open at a time, closed by a tap outside, a second tap, Escape, scrolling or a page change.
// Nico 2026-12-11: "cursor hover functionality replaced with something similar on mobile/touchscreen".
//
// What a tap reveals, by what was tapped:
//   info   - a [data-tip] marker that only explains (Estimated/Projected icons, tags, DeepScore, item keywords):
//            the tap shows its tip and does nothing else, even inside a link or a tappable row.
//   action - a [data-tip] control that also does something (a sortable column header, a toggle, a tab-opening tile,
//            a link): the tap does its job as before; a long press shows the tip instead.
//   card   - an item or augment icon that isn't a link (or one in [data-tap-preview]): its preview card
//            (components/HoverPreview.tsx), else its title.
//   title  - any other element with a title attribute, outside links and buttons: the title in the bubble.

export type TipKind = "info" | "action" | "card" | "title";
export type Trigger = { el: Element; kind: TipKind; text: string };

const INTERACTIVE =
  'a[href], button, input, select, textarea, label, summary, [role="button"], [role="tab"], [role="switch"], [role="radio"], [role="checkbox"], [role="menuitem"], [role="link"], [contenteditable="true"]';
const ACTION = 'a[href], th > button, [aria-pressed], [data-goto-build], [data-tip-act], label, select, summary';
const ICON = /\/icons\/(items|augments)\/|\/img\/item\//; // the cards in data/previews.json: augment and item icons

export function isAction(el: Element): boolean {
  return el.matches(ACTION) || !!el.querySelector("select, input, textarea");
}

/** The nearest thing a tap on `target` should reveal, or null. */
export function findTrigger(target: Element | null): Trigger | null {
  if (!target?.closest || target.closest(".touch-tip, iframe, [data-no-touch-tip]")) return null;
  if (target.tagName === "IMG" && ICON.test(target.getAttribute("src") ?? "") && (target.closest("[data-tap-preview]") || !target.closest(INTERACTIVE))) {
    return { el: target, kind: "card", text: target.closest("[title]")?.getAttribute("title")?.trim() ?? "" };
  }
  const tip = target.closest("[data-tip]");
  const text = tip?.getAttribute("data-tip")?.trim();
  if (tip && text) return { el: tip, kind: isAction(tip) ? "action" : "info", text };
  if (target.closest(INTERACTIVE)) return null;
  const titled = target.closest("[title]");
  const title = titled?.getAttribute("title")?.trim();
  if (titled && title && titled !== document.body && titled !== document.documentElement) return { el: titled, kind: "title", text: title };
  return null;
}

/** Where the bubble goes: under the trigger (above when there's no room), centred on it, kept `gap` px inside the
 *  viewport on both sides. */
export function placeTip(r: { left: number; top: number; right: number; bottom: number }, w: number, h: number, vw: number, vh: number, gap = 12): { left: number; top: number; above: boolean } {
  const above = r.bottom + 8 + h > vh - gap && r.top - 8 - h >= gap;
  const left = Math.max(gap, Math.min((r.left + r.right) / 2 - w / 2, vw - w - gap));
  return { left: Math.round(left), top: Math.round(above ? r.top - 8 - h : r.bottom + 8), above };
}

// The open tip or card, shared by TouchTips and HoverPreview so only one shows at a time.
type Listener = () => void;
const closers = new Set<Listener>();
/** Register something that closes when another tip opens or everything closes. */
export function onCloseAll(fn: Listener): () => void {
  closers.add(fn);
  return () => closers.delete(fn);
}
export function closeAll(except?: Listener): void {
  for (const fn of closers) if (fn !== except) fn();
}

/** HoverPreview shows the card for an icon tapped on a touch screen; `fallback` runs when it has none. */
export type CardRequest = { el: Element; fallback: () => void };
export const CARD_EVENT = "touchtip:card";
