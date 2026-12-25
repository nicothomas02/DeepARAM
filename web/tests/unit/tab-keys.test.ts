// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import type { KeyboardEvent } from "react";
import { tabIndexFor, tabListKeys } from "@/lib/tab-keys";

// The arrow keys on the site's tab rows (WAI-ARIA tabs): Left/Right wrap, Home/End jump, hidden and disabled tabs are
// skipped, right-to-left pages mirror Left and Right, and `activate` picks the tab that gets the focus.
function row(html: string) {
  document.body.innerHTML = `<div role="tablist">${html}</div>`;
  const list = document.querySelector<HTMLElement>('[role="tablist"]')!;
  const tabs = [...list.querySelectorAll<HTMLElement>('[role="tab"]')];
  // jsdom lays nothing out: a tab is "shown" unless it (or a parent) is hidden.
  for (const t of tabs) t.getClientRects = () => (t.closest("[hidden]") ? [] : [{}]) as unknown as DOMRectList;
  return { list, tabs };
}
function press(list: HTMLElement, target: HTMLElement, key: string, activate = false) {
  const preventDefault = vi.fn();
  tabListKeys({ key, currentTarget: list, target, preventDefault, altKey: false, ctrlKey: false, metaKey: false, shiftKey: false } as unknown as KeyboardEvent<HTMLElement>, { activate });
  return preventDefault;
}
const four = '<button role="tab">A</button><button role="tab">B</button><span hidden><button role="tab">C</button></span><button role="tab" disabled>D</button><button role="tab">E</button>';

describe("tab row arrow keys", () => {
  it("moves the focus right and left, wrapping, skipping hidden and disabled tabs", () => {
    const { list, tabs } = row(four);
    const [a, b, , , e] = tabs;
    a.focus();
    expect(press(list, a, "ArrowRight")).toHaveBeenCalled();
    expect(document.activeElement).toBe(b);
    press(list, b, "ArrowRight");
    expect(document.activeElement).toBe(e);
    press(list, e, "ArrowRight");
    expect(document.activeElement).toBe(a);
    press(list, a, "ArrowLeft");
    expect(document.activeElement).toBe(e);
  });
  it("jumps to the ends with Home and End, and leaves other keys alone", () => {
    const { list, tabs } = row(four);
    press(list, tabs[1], "End");
    expect(document.activeElement).toBe(tabs[4]);
    press(list, tabs[4], "Home");
    expect(document.activeElement).toBe(tabs[0]);
    expect(press(list, tabs[0], "Enter")).not.toHaveBeenCalled();
    expect(press(list, tabs[0], "ArrowDown")).not.toHaveBeenCalled();
  });
  it("mirrors Left and Right on a right-to-left page", () => {
    const { list, tabs } = row(four);
    list.style.direction = "rtl";
    press(list, tabs[0], "ArrowLeft");
    expect(document.activeElement).toBe(tabs[1]);
  });
  it("picks the tab that gets the focus only when asked to", () => {
    const { list, tabs } = row(four);
    const clicked = vi.fn();
    tabs[1].addEventListener("click", clicked);
    press(list, tabs[0], "ArrowRight");
    expect(clicked).not.toHaveBeenCalled();
    press(list, tabs[0], "ArrowRight", true);
    expect(clicked).toHaveBeenCalledTimes(1);
  });
  it("keeps only the selected tab in the Tab order", () => {
    expect(tabIndexFor(true)).toBe(0);
    expect(tabIndexFor(false)).toBe(-1);
  });
});
