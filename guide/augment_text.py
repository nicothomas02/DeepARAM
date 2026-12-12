"""An augment's game text with every number filled in, readable: the @placeholders@ of its description and tooltip
resolved from the augment spell's data values and calculations ("100–500 (by level) (+75% AP)"), plus a short line of
numbers the tooltip leaves out (cooldown, duration, stack limit). Used by build_data.py for every site language.

A calculation is read into a small sum (constant, by-level range, stat ratios, per-stack amounts, a ranged
multiplier) and written in the page's language with TERMS. Anything it can't read (a live counter, an unknown stat)
stays unresolved, and build_data.py drops the sentence it sits in rather than show half a number.
"""
import re

# mStat ids in a calculation's stat parts. 0/1/2 AP/Armor/AD, 4 attack speed, 6 magic resist and 12 health as the
# simulator reads them (simulator/tools/build_augments.py); 7 move speed (Tap Dancer converts it to attack speed),
# 11 ability haste (With Haste: "Move Speed equal to 70% of your Ability Haste"), 9 critical strike damage (Triggered
# Inferno and Clown College scale crits by it), 8 critical strike chance, 22 magic penetration, 29 lethality,
# 34 heal and shield power. Other ids aren't named, so a calculation using one is left unresolved.
STATS = {0: "ap", 1: "armor", 2: "ad", 4: "as", 6: "mr", 7: "ms", 8: "crit", 9: "critdmg", 11: "haste", 12: "hp",
         22: "mpen", 29: "lethality", 34: "hsp"}
BONUS_OK = {"ad", "armor", "mr", "as", "ms", "hp"}  # stats with a "bonus" form (mStatFormula 2)

# Words the filled-in numbers need, per client language. Stat names follow the game's own short forms.
TERMS = {
    "en_us": {"ap": "AP", "ad": "AD", "bonus_ad": "bonus AD", "armor": "Armor", "bonus_armor": "bonus Armor",
              "mr": "Magic Resist", "bonus_mr": "bonus Magic Resist", "as": "Attack Speed", "bonus_as": "bonus Attack Speed",
              "ms": "Move Speed", "bonus_ms": "bonus Move Speed", "crit": "Critical Strike Chance",
              "critdmg": "Critical Strike Damage", "haste": "Ability Haste", "hp": "max Health", "bonus_hp": "bonus Health",
              "mpen": "Magic Penetration", "lethality": "Lethality", "hsp": "Heal and Shield Power", "mana": "max Mana",
              "level": "{a}–{b} (by level)", "stack": "{v} per stack", "split": "{m} melee / {r} ranged",
              "cooldown": "Cooldown", "duration": "Duration", "stacks": "Max stacks", "radius": "Radius", "sec": "{v} s"},
    "ar_ae": {"ap": "قوة القدرات", "ad": "ضرر الهجوم", "bonus_ad": "ضرر الهجوم الإضافي", "armor": "الدرع", "bonus_armor": "الدرع الإضافي",
              "mr": "مقاومة السحر", "bonus_mr": "مقاومة السحر الإضافية", "as": "سرعة الهجوم", "bonus_as": "سرعة الهجوم الإضافية",
              "ms": "سرعة الحركة", "bonus_ms": "سرعة الحركة الإضافية", "crit": "فرصة الضربة الحرجة",
              "critdmg": "ضرر الضربة الحرجة", "haste": "تسريع القدرات", "hp": "أقصى صحة", "bonus_hp": "الصحة الإضافية",
              "mpen": "اختراق السحر", "lethality": "الفتك", "hsp": "قوة الشفاء والدروع", "mana": "أقصى مانا",
              "level": "{a}–{b} (حسب المستوى)", "stack": "{v} لكل تكديس", "split": "{m} قريب المدى / {r} بعيد المدى",
              "cooldown": "وقت التهدئة", "duration": "المدة", "stacks": "أقصى عدد تكديسات", "radius": "نصف القطر", "sec": "{v} ث"},
    "cs_cz": {"ap": "SS", "ad": "ÚP", "bonus_ad": "bonusové ÚP", "armor": "brnění", "bonus_armor": "bonusové brnění",
              "mr": "magická odolnost", "bonus_mr": "bonusová magická odolnost", "as": "rychlost útoku", "bonus_as": "bonusová rychlost útoku",
              "ms": "rychlost pohybu", "bonus_ms": "bonusová rychlost pohybu", "crit": "šance na kritický zásah",
              "critdmg": "kritické poškození", "haste": "zrychlení schopností", "hp": "max. zdraví", "bonus_hp": "bonusové zdraví",
              "mpen": "magický průnik", "lethality": "smrtonosnost", "hsp": "síla léčení a štítů", "mana": "max. many",
              "level": "{a}–{b} (podle úrovně)", "stack": "{v} za každý stupeň", "split": "{m} na blízko / {r} na dálku",
              "cooldown": "Přebíjení", "duration": "Trvání", "stacks": "Max. stupňů", "radius": "Poloměr", "sec": "{v} s"},
    "de_de": {"ap": "AP", "ad": "AD", "bonus_ad": "zusätzlichen AD", "armor": "Rüstung", "bonus_armor": "zusätzlichen Rüstung",
              "mr": "Magieresistenz", "bonus_mr": "zusätzlichen Magieresistenz", "as": "Angriffstempo", "bonus_as": "zusätzlichen Angriffstempos",
              "ms": "Lauftempo", "bonus_ms": "zusätzlichen Lauftempos", "crit": "kritischen Trefferchance",
              "critdmg": "kritischen Schadens", "haste": "Fähigkeitstempo", "hp": "maximalen Lebens", "bonus_hp": "zusätzlichen Lebens",
              "mpen": "Magiedurchdringung", "lethality": "Tödlichkeit", "hsp": "Heil- und Schildstärke", "mana": "maximalen Manas",
              "level": "{a}–{b} (je nach Stufe)", "stack": "{v} pro Steigerung", "split": "{m} Nahkampf / {r} Fernkampf",
              "cooldown": "Abklingzeit", "duration": "Dauer", "stacks": "Max. Steigerungen", "radius": "Radius", "sec": "{v} Sek."},
    "el_gr": {"ap": "ΔΙ", "ad": "ΖΕ", "bonus_ad": "επιπλέον ΖΕ", "armor": "Θωράκιση", "bonus_armor": "επιπλέον Θωράκιση",
              "mr": "Μαγική Αντίσταση", "bonus_mr": "επιπλέον Μαγική Αντίσταση", "as": "Ταχύτητα Επίθεσης", "bonus_as": "επιπλέον Ταχύτητα Επίθεσης",
              "ms": "Ταχύτητα Κίνησης", "bonus_ms": "επιπλέον Ταχύτητα Κίνησης", "crit": "Πιθανότητα Καίριου Χτυπήματος",
              "critdmg": "Ζημιά Καίριου Χτυπήματος", "haste": "Επιτάχυνση Ικανοτήτων", "hp": "μέγιστη Ζωή", "bonus_hp": "επιπλέον Ζωή",
              "mpen": "Μαγική Διείσδυση", "lethality": "Θνησιμότητα", "hsp": "Δύναμη Θεραπείας και Ασπίδας", "mana": "μέγιστο Μάνα",
              "level": "{a}–{b} (ανά επίπεδο)", "stack": "{v} ανά στοίβα", "split": "{m} εγγύς / {r} εξ αποστάσεως",
              "cooldown": "Χρόνος επαναφόρτισης", "duration": "Διάρκεια", "stacks": "Μέγιστες στοίβες", "radius": "Ακτίνα", "sec": "{v} δευτ."},
    "es_es": {"ap": "PH", "ad": "DA", "bonus_ad": "DA adicional", "armor": "armadura", "bonus_armor": "armadura adicional",
              "mr": "resistencia mágica", "bonus_mr": "resistencia mágica adicional", "as": "velocidad de ataque", "bonus_as": "velocidad de ataque adicional",
              "ms": "velocidad de movimiento", "bonus_ms": "velocidad de movimiento adicional", "crit": "probabilidad de impacto crítico",
              "critdmg": "daño de impacto crítico", "haste": "velocidad de habilidades", "hp": "vida máxima", "bonus_hp": "vida adicional",
              "mpen": "penetración mágica", "lethality": "letalidad", "hsp": "poder de curación y escudos", "mana": "maná máximo",
              "level": "{a}–{b} (según el nivel)", "stack": "{v} por acumulación", "split": "{m} cuerpo a cuerpo / {r} a distancia",
              "cooldown": "Enfriamiento", "duration": "Duración", "stacks": "Acumulaciones máximas", "radius": "Radio", "sec": "{v} s"},
    "es_mx": {"ap": "PH", "ad": "DA", "bonus_ad": "DA adicional", "armor": "armadura", "bonus_armor": "armadura adicional",
              "mr": "resistencia mágica", "bonus_mr": "resistencia mágica adicional", "as": "velocidad de ataque", "bonus_as": "velocidad de ataque adicional",
              "ms": "velocidad de movimiento", "bonus_ms": "velocidad de movimiento adicional", "crit": "probabilidad de golpe crítico",
              "critdmg": "daño de golpe crítico", "haste": "aceleración de habilidades", "hp": "vida máxima", "bonus_hp": "vida adicional",
              "mpen": "penetración mágica", "lethality": "letalidad", "hsp": "poder de curación y escudos", "mana": "maná máximo",
              "level": "{a}–{b} (según el nivel)", "stack": "{v} por acumulación", "split": "{m} cuerpo a cuerpo / {r} a distancia",
              "cooldown": "Enfriamiento", "duration": "Duración", "stacks": "Acumulaciones máximas", "radius": "Radio", "sec": "{v} s"},
    "fr_fr": {"ap": "PP", "ad": "AD", "bonus_ad": "AD bonus", "armor": "armure", "bonus_armor": "armure bonus",
              "mr": "résistance magique", "bonus_mr": "résistance magique bonus", "as": "vitesse d'attaque", "bonus_as": "vitesse d'attaque bonus",
              "ms": "vitesse de déplacement", "bonus_ms": "vitesse de déplacement bonus", "crit": "chances de coup critique",
              "critdmg": "dégâts des coups critiques", "haste": "accélération de compétence", "hp": "PV max", "bonus_hp": "PV bonus",
              "mpen": "pénétration magique", "lethality": "létalité", "hsp": "puissance des soins et boucliers", "mana": "mana max",
              "level": "{a}–{b} (selon le niveau)", "stack": "{v} par cumul", "split": "{m} en mêlée / {r} à distance",
              "cooldown": "Délai de récupération", "duration": "Durée", "stacks": "Cumuls max", "radius": "Rayon", "sec": "{v} s"},
    "hu_hu": {"ap": "KÉ", "ad": "SP", "bonus_ad": "bónusz SP", "armor": "páncél", "bonus_armor": "bónusz páncél",
              "mr": "mágiaellenállás", "bonus_mr": "bónusz mágiaellenállás", "as": "támadási sebesség", "bonus_as": "bónusz támadási sebesség",
              "ms": "mozgási sebesség", "bonus_ms": "bónusz mozgási sebesség", "crit": "kritikus találati esély",
              "critdmg": "kritikus sebzés", "haste": "képességgyorsítás", "hp": "max. életerő", "bonus_hp": "bónusz életerő",
              "mpen": "mágiaáthatolás", "lethality": "halálosság", "hsp": "gyógyítás- és pajzserő", "mana": "max. mana",
              "level": "{a}–{b} (szinttől függően)", "stack": "{v} töltésenként", "split": "{m} közelharci / {r} távolsági",
              "cooldown": "Töltési idő", "duration": "Időtartam", "stacks": "Max. töltés", "radius": "Sugár", "sec": "{v} mp"},
    "id_id": {"ap": "AP", "ad": "AD", "bonus_ad": "bonus AD", "armor": "Armor", "bonus_armor": "bonus Armor",
              "mr": "Magic Resist", "bonus_mr": "bonus Magic Resist", "as": "Attack Speed", "bonus_as": "bonus Attack Speed",
              "ms": "Move Speed", "bonus_ms": "bonus Move Speed", "crit": "Critical Strike Chance",
              "critdmg": "Critical Strike Damage", "haste": "Ability Haste", "hp": "Health maks.", "bonus_hp": "bonus Health",
              "mpen": "Magic Penetration", "lethality": "Lethality", "hsp": "Heal and Shield Power", "mana": "Mana maks.",
              "level": "{a}–{b} (sesuai level)", "stack": "{v} per stack", "split": "{m} melee / {r} ranged",
              "cooldown": "Cooldown", "duration": "Durasi", "stacks": "Stack maks.", "radius": "Radius", "sec": "{v} dtk"},
    "it_it": {"ap": "PA", "ad": "AD", "bonus_ad": "AD bonus", "armor": "armatura", "bonus_armor": "armatura bonus",
              "mr": "resistenza magica", "bonus_mr": "resistenza magica bonus", "as": "velocità d'attacco", "bonus_as": "velocità d'attacco bonus",
              "ms": "velocità di movimento", "bonus_ms": "velocità di movimento bonus", "crit": "probabilità di colpo critico",
              "critdmg": "danni critici", "haste": "velocità abilità", "hp": "salute massima", "bonus_hp": "salute bonus",
              "mpen": "penetrazione magica", "lethality": "letalità", "hsp": "potere di cure e scudi", "mana": "mana massimo",
              "level": "{a}–{b} (in base al livello)", "stack": "{v} per cumulo", "split": "{m} corpo a corpo / {r} a distanza",
              "cooldown": "Ricarica", "duration": "Durata", "stacks": "Cumuli massimi", "radius": "Raggio", "sec": "{v} s"},
    "ja_jp": {"ap": "魔力", "ad": "攻撃力", "bonus_ad": "増加攻撃力", "armor": "物理防御", "bonus_armor": "増加物理防御",
              "mr": "魔法防御", "bonus_mr": "増加魔法防御", "as": "攻撃速度", "bonus_as": "増加攻撃速度",
              "ms": "移動速度", "bonus_ms": "増加移動速度", "crit": "クリティカル率",
              "critdmg": "クリティカルダメージ", "haste": "スキルヘイスト", "hp": "最大体力", "bonus_hp": "増加体力",
              "mpen": "魔法防御貫通", "lethality": "物理防御貫通", "hsp": "体力回復効果およびシールド量", "mana": "最大マナ",
              "level": "{a}–{b} (レベルに応じて)", "stack": "スタックごとに{v}", "split": "近接{m} / 遠隔{r}",
              "cooldown": "クールダウン", "duration": "効果時間", "stacks": "最大スタック", "radius": "範囲", "sec": "{v}秒"},
    "ko_kr": {"ap": "주문력", "ad": "공격력", "bonus_ad": "추가 공격력", "armor": "방어력", "bonus_armor": "추가 방어력",
              "mr": "마법 저항력", "bonus_mr": "추가 마법 저항력", "as": "공격 속도", "bonus_as": "추가 공격 속도",
              "ms": "이동 속도", "bonus_ms": "추가 이동 속도", "crit": "치명타 확률",
              "critdmg": "치명타 피해량", "haste": "스킬 가속", "hp": "최대 체력", "bonus_hp": "추가 체력",
              "mpen": "마법 관통력", "lethality": "물리 관통력", "hsp": "체력 회복 및 보호막 효과", "mana": "최대 마나",
              "level": "{a}–{b} (레벨에 따라)", "stack": "중첩당 {v}", "split": "근접 {m} / 원거리 {r}",
              "cooldown": "재사용 대기시간", "duration": "지속시간", "stacks": "최대 중첩", "radius": "반경", "sec": "{v}초"},
    "pl_pl": {"ap": "MM", "ad": "OD", "bonus_ad": "dodatkowych OD", "armor": "pancerza", "bonus_armor": "dodatkowego pancerza",
              "mr": "odporności na magię", "bonus_mr": "dodatkowej odporności na magię", "as": "prędkości ataku", "bonus_as": "dodatkowej prędkości ataku",
              "ms": "prędkości ruchu", "bonus_ms": "dodatkowej prędkości ruchu", "crit": "szansy na trafienie krytyczne",
              "critdmg": "obrażeń krytycznych", "haste": "przyspieszenia umiejętności", "hp": "maks. zdrowia", "bonus_hp": "dodatkowego zdrowia",
              "mpen": "przebicia odporności na magię", "lethality": "destrukcji", "hsp": "siły leczenia i tarcz", "mana": "maks. many",
              "level": "{a}–{b} (zależnie od poziomu)", "stack": "{v} za ładunek", "split": "{m} w zwarciu / {r} z dystansu",
              "cooldown": "Czas odnowienia", "duration": "Czas trwania", "stacks": "Maks. ładunków", "radius": "Promień", "sec": "{v} sek."},
    "pt_br": {"ap": "PH", "ad": "DA", "bonus_ad": "DA bônus", "armor": "Armadura", "bonus_armor": "Armadura bônus",
              "mr": "Resistência Mágica", "bonus_mr": "Resistência Mágica bônus", "as": "Velocidade de Ataque", "bonus_as": "Velocidade de Ataque bônus",
              "ms": "Velocidade de Movimento", "bonus_ms": "Velocidade de Movimento bônus", "crit": "Chance de Acerto Crítico",
              "critdmg": "Dano de Acerto Crítico", "haste": "Aceleração de Habilidade", "hp": "Vida máxima", "bonus_hp": "Vida bônus",
              "mpen": "Penetração Mágica", "lethality": "Letalidade", "hsp": "Poder de Cura e Escudo", "mana": "Mana máxima",
              "level": "{a}–{b} (de acordo com o nível)", "stack": "{v} por acúmulo", "split": "{m} corpo a corpo / {r} à distância",
              "cooldown": "Recarga", "duration": "Duração", "stacks": "Acúmulos máximos", "radius": "Raio", "sec": "{v} s"},
    "ro_ro": {"ap": "PA", "ad": "DA", "bonus_ad": "DA bonus", "armor": "armură", "bonus_armor": "armură bonus",
              "mr": "rezistență la magie", "bonus_mr": "rezistență la magie bonus", "as": "viteză de atac", "bonus_as": "viteză de atac bonus",
              "ms": "viteză de mișcare", "bonus_ms": "viteză de mișcare bonus", "crit": "șansă de lovitură critică",
              "critdmg": "daune critice", "haste": "grabă abilități", "hp": "viață maximă", "bonus_hp": "viață bonus",
              "mpen": "penetrare magică", "lethality": "letalitate", "hsp": "putere de vindecare și scuturi", "mana": "mana maximă",
              "level": "{a}–{b} (în funcție de nivel)", "stack": "{v} per cumul", "split": "{m} corp la corp / {r} la distanță",
              "cooldown": "Timp de reîncărcare", "duration": "Durată", "stacks": "Cumuluri maxime", "radius": "Rază", "sec": "{v} sec."},
    "ru_ru": {"ap": "СУ", "ad": "СА", "bonus_ad": "доп. СА", "armor": "брони", "bonus_armor": "доп. брони",
              "mr": "сопротивления магии", "bonus_mr": "доп. сопротивления магии", "as": "скорости атаки", "bonus_as": "доп. скорости атаки",
              "ms": "скорости передвижения", "bonus_ms": "доп. скорости передвижения", "crit": "шанса критического удара",
              "critdmg": "критического урона", "haste": "ускорения умений", "hp": "макс. здоровья", "bonus_hp": "доп. здоровья",
              "mpen": "магического пробивания", "lethality": "смертоносности", "hsp": "силы лечения и щитов", "mana": "макс. маны",
              "level": "{a}–{b} (зависит от уровня)", "stack": "{v} за заряд", "split": "{m} ближний бой / {r} дальний бой",
              "cooldown": "Перезарядка", "duration": "Длительность", "stacks": "Макс. зарядов", "radius": "Радиус", "sec": "{v} сек."},
    "th_th": {"ap": "AP", "ad": "AD", "bonus_ad": "AD โบนัส", "armor": "Armor", "bonus_armor": "Armor โบนัส",
              "mr": "Magic Resist", "bonus_mr": "Magic Resist โบนัส", "as": "Attack Speed", "bonus_as": "Attack Speed โบนัส",
              "ms": "Move Speed", "bonus_ms": "Move Speed โบนัส", "crit": "Critical Strike Chance",
              "critdmg": "Critical Strike Damage", "haste": "Ability Haste", "hp": "Health สูงสุด", "bonus_hp": "Health โบนัส",
              "mpen": "Magic Penetration", "lethality": "Lethality", "hsp": "Heal and Shield Power", "mana": "Mana สูงสุด",
              "level": "{a}–{b} (ตามเลเวล)", "stack": "{v} ต่อสแต็ก", "split": "ระยะประชิด {m} / ระยะไกล {r}",
              "cooldown": "คูลดาวน์", "duration": "ระยะเวลา", "stacks": "สแต็กสูงสุด", "radius": "รัศมี", "sec": "{v} วินาที"},
    "tr_tr": {"ap": "YG", "ad": "SG", "bonus_ad": "ek SG", "armor": "Zırh", "bonus_armor": "ek Zırh",
              "mr": "Büyü Direnci", "bonus_mr": "ek Büyü Direnci", "as": "Saldırı Hızı", "bonus_as": "ek Saldırı Hızı",
              "ms": "Hareket Hızı", "bonus_ms": "ek Hareket Hızı", "crit": "Kritik Vuruş İhtimali",
              "critdmg": "Kritik Vuruş Hasarı", "haste": "Yetenek Hızı", "hp": "azami Can", "bonus_hp": "ek Can",
              "mpen": "Büyü Nüfuzu", "lethality": "Ölümcüllük", "hsp": "İyileştirme ve Kalkan Gücü", "mana": "azami Mana",
              "level": "{a}–{b} (seviyeye göre)", "stack": "yük başına {v}", "split": "yakın dövüş {m} / menzilli {r}",
              "cooldown": "Bekleme süresi", "duration": "Süre", "stacks": "Azami yük", "radius": "Yarıçap", "sec": "{v} sn."},
    "vi_vn": {"ap": "SMPT", "ad": "SMCK", "bonus_ad": "SMCK cộng thêm", "armor": "Giáp", "bonus_armor": "Giáp cộng thêm",
              "mr": "Kháng Phép", "bonus_mr": "Kháng Phép cộng thêm", "as": "Tốc Độ Đánh", "bonus_as": "Tốc Độ Đánh cộng thêm",
              "ms": "Tốc Độ Di Chuyển", "bonus_ms": "Tốc Độ Di Chuyển cộng thêm", "crit": "Tỉ Lệ Chí Mạng",
              "critdmg": "Sát Thương Chí Mạng", "haste": "Điểm Hồi Kỹ Năng", "hp": "Máu tối đa", "bonus_hp": "Máu cộng thêm",
              "mpen": "Xuyên Kháng Phép", "lethality": "Sát Lực", "hsp": "Sức Mạnh Hồi Máu và Lá Chắn", "mana": "Năng lượng tối đa",
              "level": "{a}–{b} (theo cấp)", "stack": "{v} mỗi cộng dồn", "split": "cận chiến {m} / đánh xa {r}",
              "cooldown": "Hồi chiêu", "duration": "Thời gian", "stacks": "Cộng dồn tối đa", "radius": "Bán kính", "sec": "{v} giây"},
    "zh_cn": {"ap": "法术强度", "ad": "攻击力", "bonus_ad": "额外攻击力", "armor": "护甲", "bonus_armor": "额外护甲",
              "mr": "魔法抗性", "bonus_mr": "额外魔法抗性", "as": "攻击速度", "bonus_as": "额外攻击速度",
              "ms": "移动速度", "bonus_ms": "额外移动速度", "crit": "暴击几率",
              "critdmg": "暴击伤害", "haste": "技能急速", "hp": "最大生命值", "bonus_hp": "额外生命值",
              "mpen": "法术穿透", "lethality": "穿甲", "hsp": "治疗和护盾强度", "mana": "最大法力值",
              "level": "{a}–{b}（随等级）", "stack": "每层{v}", "split": "近战{m} / 远程{r}",
              "cooldown": "冷却时间", "duration": "持续时间", "stacks": "最大层数", "radius": "半径", "sec": "{v}秒"},
    "zh_tw": {"ap": "魔法攻擊", "ad": "攻擊力", "bonus_ad": "額外攻擊力", "armor": "物理防禦", "bonus_armor": "額外物理防禦",
              "mr": "魔法防禦", "bonus_mr": "額外魔法防禦", "as": "攻擊速度", "bonus_as": "額外攻擊速度",
              "ms": "跑速", "bonus_ms": "額外跑速", "crit": "暴擊機率",
              "critdmg": "暴擊傷害", "haste": "技能加速", "hp": "最大生命", "bonus_hp": "額外生命",
              "mpen": "魔法穿透", "lethality": "物理穿透", "hsp": "治療和護盾效果", "mana": "最大魔力",
              "level": "{a}–{b}（依等級）", "stack": "每層{v}", "split": "近戰{m} / 遠程{r}",
              "cooldown": "冷卻時間", "duration": "持續時間", "stacks": "最多層數", "radius": "半徑", "sec": "{v}秒"},
}


def num(v):
    """A number as the game writes it: at most two decimals, no trailing zeros."""
    v = round(v, 2)
    return f"{v:g}" if abs(v) < 1e6 else f"{v:.0f}"


def bin_hash(name):
    h = 0x811C9DC5
    for c in name.lower().encode():
        h = ((h ^ c) * 0x01000193) & 0xFFFFFFFF
    return "{%08x}" % h


class Unresolved(Exception):
    pass


class Amount:
    """A calculation as a sum: const + by-level range (lo..hi) + stat ratios + per-stack amounts, and the share a
    ranged champion gets (None when it's the same for both)."""

    def __init__(self, const=0.0, lo=None, hi=None, stats=None, stacks=0.0):
        self.const, self.lo, self.hi, self.stats, self.stacks = const, lo, hi, dict(stats or {}), stacks
        self.ranged = None

    def __add__(self, o):
        if self.ranged is not None or o.ranged is not None:
            raise Unresolved("sum of split amounts")
        lo = hi = None
        if self.lo is not None or o.lo is not None:
            lo, hi = (self.lo or 0) + (o.lo or 0), (self.hi or 0) + (o.hi or 0)
        stats = dict(self.stats)
        for k, v in o.stats.items():
            stats[k] = stats.get(k, 0) + v
        return Amount(self.const + o.const, lo, hi, stats, self.stacks + o.stacks)

    def is_number(self):
        return self.lo is None and not self.stats and not self.stacks and self.ranged is None

    def scale(self, f):
        out = Amount(self.const * f, None if self.lo is None else self.lo * f, None if self.hi is None else self.hi * f,
                     {k: v * f for k, v in self.stats.items()}, self.stacks * f)
        out.ranged = self.ranged
        return out

    def times(self, o):
        if o.is_number():
            return self.scale(o.const)
        if self.is_number():
            return o.scale(self.const)
        raise Unresolved("product of two formulas")


class Spell:
    """One augment spell's data values and calculations, read the way the game fills its tooltip."""

    def __init__(self, sp):
        self.values = {}
        for d in sp.get("DataValues") or []:
            v = [x for x in d.get("values") or [] if x is not None]
            if v:
                self.values[d["name"].lower()] = v[0]
        self.calcs = {}
        for name, c in (sp.get("mSpellCalculations") or {}).items():
            self.calcs[name.lower()] = c
            if not name.startswith("{"):
                self.calcs[bin_hash(name)] = c
        self.used = set()  # data values the text shows, directly or through a calculation

    def calc(self, name):
        n = name.lower()
        return self.calcs.get(n) or self.calcs.get(bin_hash(name)) if not n.startswith("{") else self.calcs.get(n)

    def value(self, name):
        n = name.lower()
        if n not in self.values:
            raise Unresolved(name)
        self.used.add(n)
        return self.values[n]

    def part(self, p):
        t = p.get("__type", "")
        if t == "NumberCalculationPart":
            return Amount(p.get("mNumber", 0.0))
        if t == "NamedDataValueCalculationPart":
            return Amount(self.value(p["mDataValue"]))
        if t == "{2b25a73a}":  # a data value times max mana (Juiced: 7% of max mana, as the wiki has it)
            return Amount(stats={"mana": self.value(p["DataValue"])})
        if t == "ByCharLevelInterpolationCalculationPart":
            return Amount(lo=p.get("mStartValue", 0.0), hi=p.get("mEndValue", 0.0))
        if t == "{ee18a47b}":  # by level, between two data values
            return Amount(lo=self.value(p["StartDataValue"]), hi=self.value(p["EndDataValue"]))
        if t == "ByCharLevelBreakpointsCalculationPart":
            def at(level):
                v = p.get("mLevel1Value", 0.0) + p.get("mInitialBonusPerLevel", 0.0) * (level - 1)
                for b in p.get("mBreakpoints") or []:
                    if b.get("mLevel", 99) <= level:
                        v += b.get("mAdditionalBonusAtThisLevel", 0.0)
                return v
            if any(set(b) - {"mLevel", "mAdditionalBonusAtThisLevel", "__type"} for b in p.get("mBreakpoints") or []):
                raise Unresolved("breakpoints with per-level steps")
            return Amount(lo=at(1), hi=at(18))
        if t in ("StatByCoefficientCalculationPart", "StatByNamedDataValueCalculationPart"):
            stat = STATS.get(p.get("mStat", 0))
            if stat is None or len(set(p) - {"mStat", "mStatFormula", "mCoefficient", "mDataValue", "OutputType", "__type"}):
                raise Unresolved("stat")
            formula = p.get("mStatFormula", 0)
            if formula == 2:
                if stat not in BONUS_OK:
                    raise Unresolved("bonus stat")
                stat = "bonus_" + stat
            elif formula not in (0,):
                raise Unresolved("base stat")
            coef = p["mCoefficient"] if "mCoefficient" in p else self.value(p["mDataValue"])
            return Amount(stats={stat: coef})
        if t == "AbilityResourceByCoefficientCalculationPart":
            return Amount(stats={"mana": p.get("mCoefficient", 0.0)})
        if t == "BuffCounterByCoefficientCalculationPart":
            return Amount(stacks=p.get("mCoefficient", 0.0))
        if t == "BuffCounterByNamedDataValueCalculationPart":
            return Amount(stacks=self.value(p["mDataValue"]))
        if t == "SumOfSubPartsCalculationPart":
            out = Amount()
            for x in p.get("mSubparts") or []:
                out = out + self.part(x)
            return out
        if t == "ProductOfSubPartsCalculationPart":
            return self.part(p["mPart1"]).times(self.part(p["mPart2"]))
        if t == "{f3cbe7b2}":  # another calculation of this spell
            return self.amount(p["mSpellCalculationKey"])[0]
        raise Unresolved(t)

    def amount(self, name, depth=0):
        """(Amount, shown as a percent) for a calculation, or raise Unresolved."""
        c = self.calc(name)
        if not c or depth > 5:
            raise Unresolved(name)
        t = c.get("__type")
        if t == "GameCalculationModified":
            out, pct = self.amount(c["mModifiedGameCalculation"], depth + 1)
        elif t == "GameCalculationConditional":  # the only condition used: the champion is ranged
            req = (c.get("mConditionalCalculationRequirements") or {}).get("__type")
            if req != "IsRangedCastRequirement":
                raise Unresolved(req)
            melee, pct = self.amount(c["mDefaultGameCalculation"], depth + 1)
            ranged, _ = self.amount(c["mConditionalGameCalculation"], depth + 1)
            if not (melee.is_number() and ranged.is_number()) or not melee.const:
                raise Unresolved("conditional")
            melee.ranged = ranged.const / melee.const
            return melee, pct
        elif t in ("GameCalculation", "{e9a3c91d}"):
            out = Amount()
            for p in c.get("mFormulaParts") or []:
                out = out + self.part(p)
            pct = bool(c.get("mDisplayAsPercent"))
        else:
            raise Unresolved(t)
        if c.get("mMultiplier"):
            out = out.times(self.part(c["mMultiplier"]))
        if c.get("mRangedMultiplier"):  # {e9a3c91d}: ranged champions get this share
            f = self.part(c["mRangedMultiplier"])
            if not f.is_number():
                raise Unresolved("ranged multiplier")
            if f.const != 1:
                out.ranged = f.const
        return out, pct


FRACTION = {"as", "bonus_as", "crit", "critdmg", "hsp"}  # stats held as fractions (0.25 is 25%)


def sig(v):
    """A ranged champion's share of a number, rounded the way the game shows it (100.05 -> 100, 39.97 -> 40)."""
    return float(f"{v:.3g}") if abs(v) >= 1 else v


def write(a, pct, terms, factor=1.0, unit=None):
    """An Amount in words: "100–500 (by level) (+75% AP)", "25% (+5% / 100 AP)", "75 melee / 50 ranged".
    pct: shown as a percent; unit: what one unit of the amount is in the shown number (100 for a fraction shown as a
    percent, 1 when the text already puts a "%" after it)."""
    unit = (100.0 if pct else 1.0) if unit is None else unit
    suffix = "%" if pct else ""

    def base(x, r=lambda v: v):
        parts = []
        if x.lo is not None:
            lo, hi = r((x.lo + x.const) * unit * factor), r((x.hi + x.const) * unit * factor)
            parts.append(num(lo) + suffix if num(lo) == num(hi) else
                         terms["level"].format(a=num(lo) + suffix, b=num(hi) + suffix))
        elif x.const or not (x.stats or x.stacks):
            parts.append(num(r(x.const * unit * factor)) + suffix)
        for k, v in x.stats.items():
            v = r(v * factor)
            if k in FRACTION:  # per 1% of the stat: "+7.5 / 1% Heal and Shield Power"
                ratio = f"{num(v * unit / 100)}{suffix} / 1% {terms[k]}"
            elif pct and abs(v * unit) < 1:  # a percent per point of a stat reads better per 100 points
                ratio = f"{num(v * unit * 100)}% / 100 {terms[k]}"
            else:
                ratio = f"{num(v * (unit if pct else 100))}% {terms[k]}"
            parts.append(f"(+{ratio})" if parts else ratio)
        if x.stacks:
            st = terms["stack"].format(v=num(r(x.stacks * unit * factor)) + suffix)
            parts.append(f"(+{st})" if parts else st)
        return " ".join(parts)

    if a.ranged is not None:
        m = Amount(a.const, a.lo, a.hi, a.stats, a.stacks)
        return terms["split"].format(m=base(m), r=base(m.scale(a.ranged), sig))
    return base(a)


def resolve(text, spell, terms):
    """Fill the text's @Name@ and @Name*factor@ placeholders that are calculations; data values are left for fill()."""
    def rep(m):
        name, factor, pct_after = m.group(1), 1.0, m.group(3)
        if m.group(2):
            try:
                factor = float(m.group(2))
            except ValueError:
                return m.group(0)
        if name.lower() in spell.values or not spell.calc(name):
            return m.group(0)
        try:
            a, pct = spell.amount(name)
        except Unresolved:
            return "?" + pct_after
        if pct:
            pct_after = ""  # already written as a percent
        if a.is_number():  # a plain number: written like any other value
            return num(a.const * factor * (100 if pct else 1)) + ("%" if pct else "") + pct_after
        if pct_after and not pct:  # the text puts "%" after the number: its units are already percent
            return write(a, True, terms, factor, unit=1.0)
        return write(a, pct, terms, factor) + pct_after
    return re.sub(r"@([A-Za-z0-9_.{}]+)(?:\*(-?[0-9.]+))?@(%?)", rep, text or "")


# Data values the tooltip leaves out that a player can still use, by name: (term, names). Only names whose meaning
# is plain are read; each value is shown when it's the only one of its kind and the text doesn't already have it.
HIDDEN = (("cooldown", ("cooldown", "auracooldown", "augmentcooldown")),
          ("duration", ("duration", "buffduration", "buff_duration")),
          ("radius", ("radius", "aoeradius", "aoe_radius", "explosionradius", "damageradius", "blastradius")),
          # The Boom and the Bass stores up to 2 empowered Attacks (game-checked, verified_interactions.json)
          ("stacks", ("maxstacks", "max_counters")))


# Augments whose matching value isn't what the label says, or that no other source confirms (read against the
# League wiki's augment pages, 2026-12-11): Armored Impact's "cooldown" is the 10 s window to use the empowered
# Attack, Ethereal Weapon's text says 1 s where the value is 1.5, Escape Plan's shield lasts 5.5 s, Rite of
# Ascension's 375 isn't its 400 consume range, Get Jinxed's radius grows. The rest have nothing to check them by.
NOT_SHOWN = {3049, 1029, 1333, 2099, 3004, 1328, 2010, 1348, 1105, 1149, 1326, 1347, 2126, 2005, 1421, 1401, 2134}


def hidden(spell, shown, terms, aid=None):
    """A line of numbers the text leaves out, like "Cooldown: 70 s · Radius: 450", or ""."""
    if aid in NOT_SHOWN:
        return ""
    have = set(re.findall(r"\d+(?:\.\d+)?", shown))
    out = []
    for term, names in HIDDEN:
        vals = {spell.values[n] for n in names if n in spell.values and n not in spell.used and spell.values[n] > 0}
        if len(vals) != 1:
            continue
        v = num(vals.pop())
        if v in have and term != "stacks":  # a small stack count is too common a number to look for
            continue
        shown_v = terms["sec"].format(v=v) if term in ("cooldown", "duration") else v
        out.append(f"{terms[term]}: {shown_v}")
    return " · ".join(out)
