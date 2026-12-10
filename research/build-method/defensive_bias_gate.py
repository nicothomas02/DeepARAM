# 12-10: would the 11-24 'defensive items bought when behind look 2-3 pts worse' pattern flip augmentRealGate swaps? (needs /tmp/gate item-real-lead.json from #1182)
import json, sys
dd = json.load(open('web/public/assets/dd/16.23.1/data/en_US/item.json'))['data']
lead = json.load(open('web/src/data/item-real-lead.json' if False else '/tmp/gate/web/src/data/item-real-lead.json'))
ch = json.load(open('/mnt/project-files/research/hand-rules/augment-real-gate-changes.json'))['changes']
names = json.load(open('web/src/data/champion-ids.json'))
def defensive(i):
    it = dd.get(str(i)); 
    if not it: return None
    s = it.get('stats', {})
    off = any(k in s for k in ('FlatPhysicalDamageMod','FlatMagicDamageMod','PercentAttackSpeedMod','FlatCritChanceMod'))
    dfn = any(k in s for k in ('FlatArmorMod','FlatSpellBlockMod'))
    return dfn and not off
keys = lead['keys']
def L(champ, i):
    import re; cid = keys.get(re.sub(r'[^a-z]','',champ.lower()))
    if cid is None: return None
    return lead['champions'].get(str(cid), {}).get(str(i))
tot=0; flips=0; flipm=0; defn=0; gaps=[]; examples=[]
for c in ch:
    a = L(c['champ'], c['without']); b = L(c['champ'], c['with_gate'])
    if not a or not b: continue
    tot += c['moments']
    gap = b[0]-a[0]
    gaps.append(gap)
    da, db = defensive(c['without']), defensive(c['with_gate'])
    if da and not db:  # gate replaced a defensive item with a non-defensive: defensive underrated by ~2.5
        defn += c['moments']
        if gap - 2.5 <= 2*((a[1]**2+b[1]**2)**.5)*0 + 0:  # gap would no longer favour the gate's pick
            flips += 1; flipm += c['moments']; examples.append((c['champ'], dd[str(c['without'])]['name'], dd[str(c['with_gate'])]['name'], round(gap,1)))
print('moments with lead rows', tot, 'pairs', len(gaps))
gaps.sort(); print('gap median', round(gaps[len(gaps)//2],1), 'p10', round(gaps[len(gaps)//10],1))
print('defensive replaced by non-defensive moments', defn)
print('would flip with +2.5 for defensive:', flips, 'pairs', flipm, 'moments'); print(examples[:15])
