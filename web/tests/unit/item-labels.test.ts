import { isValidElement, type ReactElement } from "react";
import { describe, expect, it } from "vitest";
import labels from "@/data/item-labels.json";
import { withTerms } from "@/components/ItemLabels";

const TERMS: [string, string][] = [
  ["Wounds", "Reduces the effectiveness of Healing and Regeneration effects."],
  ["Slow", "Move speed is reduced."],
];
const tags = (nodes: ReturnType<typeof withTerms>) =>
  nodes.filter(isValidElement).map((n) => (n as ReactElement<{ children: string; "data-tip": string }>).props);

describe("item labels and keyword hovers", () => {
  it("reads the Mayhem shop's labels and keyword definitions", () => {
    expect((labels.labels as Record<string, string>)["3075"]).toBe("Anti-Healing");
    expect(labels.terms.map(([t]) => t)).toContain("Wounds");
  });

  it("explains the first use of each keyword, on whole words only", () => {
    const seen = new Set<string>();
    const out = tags(withTerms("Apply 40% Wounds and Slow them. More Wounds later; slower is not Slow twice.", TERMS, seen));
    expect(out.map((p) => p.children)).toEqual(["Wounds", "Slow"]);
    expect(out[0]["data-tip"]).toBe("Wounds: Reduces the effectiveness of Healing and Regeneration effects.");
    expect(tags(withTerms("Wounds again in the next paragraph.", TERMS, seen))).toEqual([]);
  });

  it("finds keywords in scripts without spaces", () => {
    const out = tags(withTerms("적에게 고통스러운 상처를 입힙니다.", [["고통스러운 상처", "치유 효과 감소"]], new Set()));
    expect(out.map((p) => p.children)).toEqual(["고통스러운 상처"]);
  });

  it("leaves text without keywords as it is", () => {
    expect(withTerms("Gain Attack Speed.", TERMS, new Set())).toEqual(["Gain Attack Speed."]);
  });
});
