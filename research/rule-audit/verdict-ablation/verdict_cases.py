"""Seed casebook of Nico's verdicts from test-cases/nico-review.md: each flag (bold title) with the verdict line under
it, a rough kind from its words (wrong / fine / open: checked by hand before grading), and section date.
    python3 research/rule-audit/verdict-ablation/verdict_cases.py nico-review.md out.json
"""
import json, re, sys
lines = open(sys.argv[1]).read().splitlines()
cases, sec, cur = [], "", None
def kind(v):
    l = v.lower()
    if not l.strip() or "asked" in l and "verdict" not in l[:5]: pass
    if re.search(r"\bwrong\b|\bbug\b|conflict|questionable|doubtful|shouldn't|makes no sense", l): return "wrong"
    if re.search(r"\bfine\b|\bkeep\b|plausible|\bgood\b|\breal\b|makes sense|\byes\b", l): return "fine"
    return "open"
for ln in lines:
    if ln.startswith("## "): sec = ln[3:].strip(); continue
    m = re.match(r"^\s*(?:\d+\.|-)\s+\*\*(.+?)\*\*(.*)", ln)
    if m:
        cur = {"section": sec, "case": (m.group(1) + m.group(2)).strip()[:400], "verdict": ""}
        cases.append(cur)
        v = re.search(r"Verdict[^:]*:\s*(.*)", m.group(2))
        if v: cur["verdict"] = v.group(1)[:600]
        continue
    v = re.match(r"^\s*Verdict[^:]*:\s*(.*)", ln)
    if v and cur is not None and not cur["verdict"]:
        cur["verdict"] = v.group(1)[:600]
# Q&A batches: "Answers ..." followed by numbered answers, matched to the numbered questions above them in the section.
qs, in_ans = {}, False
for ln in lines:
    if ln.startswith("## "): qs, in_ans, sec = {}, False, ln[3:].strip(); continue
    if ln.startswith("Answers"): in_ans = True; continue
    m = re.match(r"^(\d+)\.\s+(.*)", ln)
    if m and not in_ans and "**" not in ln: qs[m.group(1)] = m.group(2)
    elif m and in_ans: cases.append({"section": sec, "case": qs.get(m.group(1), "(see batch list)")[:400], "verdict": m.group(2)[:600]})
for c in cases: c["kind"] = kind(c["verdict"]) if c["verdict"] else "unanswered"
for i, c in enumerate(cases, 1): c["id"] = i
json.dump(cases, open(sys.argv[2], "w"), indent=1)
import collections; print(len(cases), collections.Counter(c["kind"] for c in cases))
