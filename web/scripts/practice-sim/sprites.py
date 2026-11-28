"""Practice game artifact: packs champion, augment and item icons into three webp sprite sheets + an index.
python3 sprites.py <data-dir> <out-dir>   (run from web/; icons from public/)"""
import json, os, re, sys
from PIL import Image
data, out = sys.argv[1], sys.argv[2]
os.makedirs(out, exist_ok=True)
pub = "public"
ov = json.load(open(f"{data}/overlay.json")); picks = json.load(open(f"{data}/picks.json")); kinds = json.load(open(f"{data}/kinds.json"))
idx = {}
def sheet(name, files, size, cols=16):
    files = [(k, p) for k, p in files if os.path.exists(p)]
    rows = (len(files) + cols - 1) // cols
    im = Image.new("RGBA", (cols * size, max(1, rows) * size), (0, 0, 0, 0))
    m = {}
    for i, (k, p) in enumerate(files):
        try: t = Image.open(p).convert("RGBA").resize((size, size), Image.LANCZOS)
        except Exception as e: print("skip", p, e); continue
        im.paste(t, ((i % cols) * size, (i // cols) * size)); m[str(k)] = i
    im.save(f"{out}/{name}.webp", "WEBP", quality=82, method=6)
    idx[name] = {"size": size, "cols": cols, "rows": rows, "map": m}
    print(name, len(m), os.path.getsize(f"{out}/{name}.webp"))
sheet("champs", [(c["id"], f"{pub}/icons/champions/{c['id']}.webp") for c in ov["champions"]], 64)
augs = sorted({int(x) for x in picks["augments"]} | {int(f[:-5]) for f in os.listdir(f"{pub}/icons/augments") if f.endswith(".webp") and f[:-5].isdigit()})
sheet("augs", [(a, f"{pub}/icons/augments/{a}.webp") for a in augs], 64)
nums = set()
def walk(x):
    if isinstance(x, dict):
        for v in x.values(): walk(v)
    elif isinstance(x, list):
        for v in x: walk(v)
    elif isinstance(x, str):
        m = re.search(r"/img/item/(\d+)\.png$", x)
        if m: nums.add(int(m.group(1)))
walk(ov)
d = f"{pub}/assets/dd/16.23.1/img/item"
for i in kinds["recipes"]:
    i = int(i)
    nums.add(220000 + i if os.path.exists(f"{d}/{220000 + i}.png") else i)
nums |= {i for i in (int(f[:-4]) for f in os.listdir(d) if f[:-4].isdigit()) if i < 10000}
sheet("items", [(n, f"{d}/{n}.png") for n in sorted(nums)], 48, 24)
json.dump(idx, open(f"{out}/sprites.json", "w"))
