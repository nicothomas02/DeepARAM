// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { closeAll, findTrigger, onCloseAll, placeTip } from "@/lib/touch-tip";

// Touch tips (Nico 2026-12-11: hover has a touch equivalent): what a tap reveals and where the bubble goes.
const html = (s: string) => {
  document.body.innerHTML = s;
  return (sel: string) => document.querySelector(sel)!;
};

describe("findTrigger", () => {
  it("an info marker opens its tip, even inside a link", () => {
    const q = html('<a href="/x"><button class="est-mark" data-tip="Estimated: few games"><svg><path id="p"/></svg></button></a>');
    expect(findTrigger(q("#p"))).toMatchObject({ kind: "info", text: "Estimated: few games", el: q("button") });
  });
  it("a control with a tip keeps its tap; its tip is a long press", () => {
    const q = html('<table><tr><th><button data-tip="Games played">Games</button></th></tr></table><button data-tip="DeepScore" aria-pressed="true" id="t">x</button><span data-tip="Goes" data-goto-build="aram" id="g">y</span>');
    expect(findTrigger(q("th button"))?.kind).toBe("action");
    expect(findTrigger(q("#t"))?.kind).toBe("action");
    expect(findTrigger(q("#g"))?.kind).toBe("action");
  });
  it("an item or augment icon outside a link shows its card; inside a link only in [data-tap-preview]", () => {
    const q = html('<span title="Rabadon"><img id="a" src="/assets/dd/16.24.1/img/item/3089.png"></span><a href="/items/x"><img id="b" src="/icons/items/1.webp"></a><div data-tap-preview><a href="/augments/y"><img id="c" src="/icons/augments/y.webp"></a></div>');
    expect(findTrigger(q("#a"))).toMatchObject({ kind: "card", text: "Rabadon" });
    expect(findTrigger(q("#b"))).toBeNull();
    expect(findTrigger(q("#c"))?.kind).toBe("card");
  });
  it("a title outside links and buttons shows; inside them the tap stays theirs", () => {
    const q = html('<span class="syn-pill" title="Leans on the estimate"><b id="in">Est</b></span><a href="/c" title="Ahri"><span id="l">Ahri</span></a><button title="Remove" id="x">x</button><p id="none">text</p>');
    expect(findTrigger(q("#in"))).toMatchObject({ kind: "title", text: "Leans on the estimate" });
    expect(findTrigger(q("#l"))).toBeNull();
    expect(findTrigger(q("#x"))).toBeNull();
    expect(findTrigger(q("#none"))).toBeNull();
  });
  it("ignores the bubble itself and empty tips", () => {
    const q = html('<div class="touch-tip" title="t"><span id="t">tip</span></div><button data-tip="  " id="e">e</button>');
    expect(findTrigger(q("#t"))).toBeNull();
    expect(findTrigger(q("#e"))).toBeNull();
  });
});

describe("placeTip", () => {
  const vw = 390;
  const vh = 844;
  it("stays inside a 390px screen at either edge", () => {
    const right = placeTip({ left: 370, right: 384, top: 100, bottom: 114 }, 288, 60, vw, vh);
    expect(right.left + 288).toBeLessThanOrEqual(vw - 12);
    const left = placeTip({ left: 2, right: 16, top: 100, bottom: 114 }, 288, 60, vw, vh);
    expect(left.left).toBeGreaterThanOrEqual(12);
    expect(left.top).toBe(122);
    expect(left.above).toBe(false);
  });
  it("goes above when there's no room below", () => {
    const p = placeTip({ left: 100, right: 120, top: 800, bottom: 820 }, 200, 80, vw, vh);
    expect(p.above).toBe(true);
    expect(p.top).toBe(800 - 8 - 80);
  });
});

describe("one open at a time", () => {
  it("closeAll closes every other open tip or card", () => {
    const shut: string[] = [];
    const a = () => shut.push("a");
    const offA = onCloseAll(a);
    const offB = onCloseAll(() => shut.push("b"));
    closeAll(a);
    expect(shut).toEqual(["b"]);
    offA();
    offB();
  });
});
