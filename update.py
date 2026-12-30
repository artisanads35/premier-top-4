#!/usr/bin/env python3
"""Télécharge les données du set en cours (CommunityDragon) et écrit app/data/game.json.

Usage : python3 update.py [--force]
"""
import html
import json
import os
import re
import sys
import time
import urllib.request

ROOT = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(ROOT, "app", "data", "game.json")
CD = "https://raw.communitydragon.org/latest/"
ICON_BASE = CD + "game/"

SCALES = {
    "scaleAP": "puissance", "scaleAD": "dégâts d'attaque", "scaleHealth": "PV",
    "scaleAS": "vitesse d'attaque", "scaleArmor": "armure", "scaleMR": "résistance magique",
    "scaleDA": "amplification des dégâts", "scaleCrit": "chances de critique",
    "scaleCritMult": "dégâts critiques", "scaleDR": "durabilité", "scaleManaRegen": "régén. de mana",
    "scaleSV": "omnivampirisme", "scaleMana": "mana", "goldCoins": "PO", "star": "★",
}


def fetch(path):
    req = urllib.request.Request(CD + path, headers={"User-Agent": "tft-starter-app"})
    with urllib.request.urlopen(req, timeout=90) as r:
        return json.loads(r.read().decode("utf-8"))


def write_json(path, obj):
    """Écriture atomique : l'app ne lit jamais un fichier à moitié écrit."""
    os.makedirs(os.path.dirname(path), exist_ok=True)
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(obj, f, ensure_ascii=False, separators=(",", ":"))
    os.replace(tmp, path)


def read_json(path, default=None):
    try:
        with open(path, encoding="utf-8") as f:
            return json.load(f)
    except (OSError, ValueError):
        return default


def num(x):
    if x is None:
        return "\u241f"
    x = round(float(x), 2)
    return str(int(x)) if x == int(x) else str(x).replace(".", ",")


def value(expr, variables):
    """Évalue '@Nom@' ou '@Nom*100@'. Les listes deviennent '1★/2★/3★'."""
    name, _, mult = expr.partition("*")
    v = variables.get(name.lower())
    if v is None:
        return "\u241f"
    try:
        k = float(mult) if mult else 1.0
    except ValueError:
        k = 1.0
    if isinstance(v, list):
        stars = [num(x * k) if x is not None else "\u241f" for x in v[1:4]]
        return stars[0] if len(set(stars)) == 1 else "/".join(stars)
    return num(v * k) if isinstance(v, (int, float)) else str(v)


def clean(text, variables):
    text = re.sub(r"@([^@<>\s]+)@", lambda m: value(m.group(1), variables), text or "")
    text = re.sub(r"%i:(\w+)%", lambda m: " " + SCALES.get(m.group(1), "") + " ", text)
    text = re.sub(r"<br\s*/?>|</row>", "\n", text, flags=re.I)
    text = re.sub(r"<[^>]+>", "", text)
    text = html.unescape(text).replace("\xa0", " ")
    # {Set19.Unit...} : valeurs que le jeu ne calcule qu'en cours de partie.
    text = re.sub(r"\(\{[\w.]+\}[^)]*\)|\{[\w.]+\}", "", text)
    text = re.sub(r"[ \t]+", " ", text)
    text = re.sub(r"\(\s+", "(", text)
    text = re.sub(r"\s+([),.])", r"\1", text)
    text = re.sub(r" *\n *", "\n", text)
    text = re.sub(r"% %", "%", text)
    text = re.sub(r"^(\d+)\)", r"(\1)", text.strip())
    text = re.sub("\u241f%?", "X", text)
    return re.sub(r"\n{3,}", "\n\n", text).strip()


def lower(d):
    return {k.lower(): v for k, v in (d or {}).items()}


def trait_text(t):
    """Chaque ligne <row> correspond à un palier, avec ses propres valeurs."""
    effects = t["effects"]
    base = lower(effects[0]["variables"]) if effects else {}
    desc = t["desc"] or ""
    rows, idx = [], 0

    def take(m):
        nonlocal idx
        body = m.group(1)
        mark = re.match(r"\s*\((\d+)\)", body)
        eff = None
        if mark:
            eff = next((e for e in effects if e["minUnits"] == int(mark.group(1))), None)
        if eff is None and idx < len(effects):
            eff = effects[idx]
        idx += 1
        rows.append(clean(body, lower(eff["variables"]) if eff else base))
        return ""

    intro = re.sub(r"<row>(.*?)</row>", take, desc, flags=re.S | re.I)
    return clean(intro, base), [r for r in rows if r]


def item_kind(it):
    tags = " ".join(it.get("tags") or [])
    if "Item.Component" in tags:
        return "composant"
    if "Emblem" in tags:
        return "emblème"
    if "Radiant" in tags and "Consumable" not in tags:
        return "radieux"
    if "Artifact" in tags:
        return "artefact"
    if "Item.Support" in tags:
        return "soutien"
    if "Craftable" in tags:
        return "complet"
    return "spécial"


def icon(p):
    return ICON_BASE + p.lower().replace(".tex", ".png").replace(".dds", ".png") if p else ""


def current_set(raw):
    best = None
    for s in raw["setData"]:
        m = re.match(r"^TFTSet(\d+)$", s.get("mutator") or "")
        if m and (best is None or int(m.group(1)) > best[0]):
            best = (int(m.group(1)), s)
    if not best:
        raise ValueError("Aucun set trouvé dans les données")
    return best


def build(fr, en, version):
    number, s = current_set(fr)
    _, s_en = current_set(en)
    items = {i["apiName"]: i for i in fr["items"]}
    en_names = {i["apiName"]: i["name"] for i in en["items"]}
    en_names.update({c["apiName"]: c["name"] for c in s_en["champions"]})
    en_names.update({t["apiName"]: t["name"] for t in s_en["traits"]})

    traits = []
    for t in s["traits"]:
        intro, rows = trait_text(t)
        traits.append({"id": t["apiName"], "name": t["name"], "en": en_names.get(t["apiName"], ""),
                       "icon": icon(t["icon"]), "desc": intro, "rows": rows,
                       "steps": [{"n": e["minUnits"], "style": e.get("style", 1)} for e in t["effects"]]})
    trait_id = {t["name"]: t["id"] for t in traits}

    champs = []
    for c in s["champions"]:
        if not c["traits"]:
            continue
        ab = c["ability"]
        variables = {v["name"].lower(): v["value"] for v in ab.get("variables") or []}
        st = c["stats"]
        champs.append({
            "id": c["apiName"], "name": c["name"], "en": en_names.get(c["apiName"], ""),
            "cost": c["cost"], "role": c.get("role") or "", "icon": icon(c.get("squareIcon") or c.get("tileIcon")),
            "traits": [trait_id[x] for x in c["traits"] if x in trait_id],
            "ability": {"name": ab["name"], "desc": clean(ab["desc"], variables), "icon": icon(ab["icon"])},
            "stats": {k: st.get(k) for k in ("hp", "armor", "magicResist", "damage", "attackSpeed", "range", "initialMana", "mana")},
        })
    # Deux champions homonymes (ex. les deux Akali) : on précise le premier trait.
    seen = {}
    for c in champs:
        seen.setdefault(c["name"], []).append(c)
    names = {t["id"]: t["name"] for t in traits}
    for group in seen.values():
        if len(group) > 1:
            for c in group:
                c["name"] += " (" + names[c["traits"][0]] + ")"

    def item(api, augment):
        i = items[api]
        tags = i.get("tags") or []
        o = {"id": api, "name": i["name"], "en": en_names.get(api, ""), "icon": icon(i["icon"]),
             "desc": clean(i["desc"], lower(i.get("effects"))),
             "traits": i.get("associatedTraits") or []}
        if augment:
            o["tier"] = i.get("tier") or ""
            o["tags"] = [t.rsplit(".", 1)[-1] for t in tags if ".Category." in t or ".Property." in t]
        else:
            o["kind"] = item_kind(i)
            o["from"] = i.get("composition") or []
            o["cats"] = [t.rsplit(".", 1)[-1] for t in tags if ".Equippable.Category." in t]
        return o

    its = [item(a, False) for a in s["items"] if a in items and items[a].get("name")]
    augs = [item(a, True) for a in s["augments"] if a in items and items[a].get("name")
            and "Augment.ExcludeFromCatalog" not in (items[a].get("tags") or [])]

    augs = list({a["id"]: a for a in augs}.values())  # la source répète certains augments

    # Champions donnés ou transformés par chaque augment.
    pats = [(c["id"], re.compile(r"(?<!\w)" + re.escape(c["name"].split(" (")[0]) + r"(?!\w)")) for c in champs]
    for x in augs:
        x["champs"] = [cid for cid, p in pats if p.search(x["desc"])]

    if len(champs) < 40 or len(traits) < 15 or len(its) < 40:
        raise ValueError("Données incomplètes : %d champions, %d traits, %d objets" % (len(champs), len(traits), len(its)))
    return {"set": number, "version": version, "updated": int(time.time()),
            "champions": champs, "traits": traits, "items": its, "augments": augs}


def patch_since(old, version):
    """Date de début du patch : l'instant où la version change, sinon celle notée dans patch.json."""
    short = lambda v: (v or "").split(".")[:2]
    if old.get("version") and short(old["version"]) != short(version):
        return int(time.time())
    start = (read_json(os.path.join(ROOT, "app", "content", "patch.json")) or {}).get("start")
    return old.get("since") or (int(time.mktime(time.strptime(start, "%Y-%m-%d"))) if start else 0)


def update(force=False):
    """Retourne True si les données ont changé."""
    version = fetch("content-metadata.json")["version"]
    old = read_json(OUT) or {}
    if old.get("version") == version and not force:
        return False
    data = build(fetch("cdragon/tft/fr_fr.json"), fetch("cdragon/tft/en_us.json"), version)
    data["since"] = patch_since(old, version)
    write_json(OUT, data)
    return True


if __name__ == "__main__":
    changed = update("--force" in sys.argv)
    g = read_json(OUT)
    print(("Mis à jour" if changed else "Déjà à jour") + " : set %s, version %s, %d champions, %d traits, %d objets, %d augments" % (
        g["set"], g["version"].split("+")[0], len(g["champions"]), len(g["traits"]), len(g["items"]), len(g["augments"])))
