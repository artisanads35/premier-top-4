"""Repère les compos réellement jouées en regroupant les plateaux qui se ressemblent."""
from collections import Counter, defaultdict
from itertools import combinations

MIN_GAMES = 40        # plateaux nécessaires pour publier une compo
LEADERS = 700         # plateaux types comparés à tous les autres
NEAR = .55            # part de champions en commun pour être « la même compo »


def matches(units, comp):
    """Même règle pour toutes les compos : le carry équipé et au moins 6 champions prévus."""
    return (comp["carry"] in units and len(units[comp["carry"]][1]) >= 2
            and sum(u in units for u in comp["units"]) >= min(6, len(comp["units"])))


def clusters(boards):
    """boards : [(placement, {champion: (étoiles, objets)}, traits)] -> groupes, du plus joué au moins joué."""
    bit, masks = {}, []
    for _, units, _ in boards:
        m = 0
        for u in units:
            m |= 1 << bit.setdefault(u, len(bit))
        masks.append(m)
    size = {m: bin(m).count("1") for m in set(masks)}
    left = [i for i, m in enumerate(masks) if size[m] >= 6]
    leaders = [m for m, _ in Counter(masks[i] for i in left if size[masks[i]] >= 8).most_common(LEADERS)]
    near = {}
    for a in leaders:
        near[a] = set()
        for i in left:
            m = masks[i]
            both = bin(a & m).count("1")
            if both >= NEAR * (size[a] + size[m] - both):
                near[a].add(i)
    out = []
    while near:
        a = max(near, key=lambda k: len(near[k]))
        group = near.pop(a)
        if len(group) < MIN_GAMES / 2:
            break
        out.append([boards[i] for i in sorted(group)])
        for k in near:
            near[k] -= group
    return out


def odds_cap(level):
    return {4: 2, 5: 3, 6: 3, 7: 4}.get(level, 5)


def ramp(units, carry, freq, champs, steps):
    """Plateau conseillé par niveau : champions accessibles qui activent le plus de traits, en gardant ceux déjà posés."""
    cost = lambda u: champs[u]["cost"]
    front = lambda u: champs[u]["stats"]["range"] <= 2
    order = sorted(units, key=lambda u: -freq[u])
    levels, prev = {9: units[:]}, None
    wanted = {t for u in units for t in champs[u]["traits"]}
    for lv in (4, 5, 6, 7):
        cap = odds_cap(lv)
        pool = [u for u in order if cost(u) <= cap]
        extra = sorted((u for u, c in champs.items() if u not in units and 1 <= c["cost"] <= min(cap, 3) and set(c["traits"]) & wanted),
                       key=lambda u: (-len(set(champs[u]["traits"]) & wanted), cost(u), u))
        pool += extra[:max(4, lv + 3 - len(pool))]
        pool = list(dict.fromkeys((prev or []) + pool))[:13]

        def score(team):
            n = Counter(t for u in team for t in champs[u]["traits"])
            s = sum(sum(1.0 for k in steps[t] if 1 < k <= c) for t, c in n.items() if t in steps)
            s += 1.1 * sum(u in units for u in team) + .9 * sum(u in (prev or []) for u in team)
            f = sum(front(u) for u in team)
            return s - .8 * max(0, lv // 2 - f) - .8 * max(0, 1 - (lv - f))
        prev = list(max(combinations(pool, lv), key=score))
        levels[lv] = prev
    eight = order[:8] if carry in order[:8] else order[:7] + [carry]
    levels[8] = eight
    return {str(k): levels[k] for k in sorted(levels)}


def describe(group, game):
    champs = {c["id"]: c for c in game["champions"]}
    traits = {t["id"]: t for t in game["traits"]}
    craft = {i["id"]: set(i.get("cats") or []) for i in game["items"] if i["kind"] == "complet" and "Tactician" not in i["id"]
             and "ThievesGloves" not in i["id"] and "ThiefsGloves" not in i["id"]}   # ces gants occupent les 3 emplacements
    steps = {t["id"]: [s["n"] for s in t["steps"]] for t in game["traits"]}
    freq, three, gear = Counter(), Counter(), defaultdict(Counter)
    tr = Counter()
    for p, units, active_traits in group:
        for t, k in active_traits:
            tr[t] += k
        freq.update(list(units))
        for u, (_, items) in units.items():
            if len(items) >= 2:
                three[u] += 1
                gear[u].update(i for i in items if i in craft)
    real = [u for u, _ in freq.most_common() if champs[u]["cost"] <= 5 and champs[u]["traits"]]
    units = real[:9]
    tank = lambda u: champs[u]["role"].endswith("Tank")
    # Un porteur de dégâts porte surtout des objets offensifs.
    def offense(u):
        n = sum(gear[u].values())
        return n and sum(k for i, k in gear[u].items() if craft[i] & {"Attack", "Magic"} and "Tank" not in craft[i]) / n >= .55
    hitters = sorted((u for u in units if offense(u)), key=lambda u: (-three[u], -champs[u]["cost"]))
    if not hitters or len(units) < 8:
        return None
    carry = hitters[0]
    walls = sorted((u for u in units if u not in hitters), key=lambda u: -three[u])
    holders = [carry] + [u for u in hitters[1:2] if three[u] >= .25 * len(group)] + [u for u in walls[:1] if three[u] >= .25 * len(group)]
    items = {u: [i for i, _ in gear[u].most_common(3)] for u in holders}
    n = Counter(t for u in units for t in champs[u]["traits"])
    active = {t: max([k for k in steps[t] if k <= c] or [0]) for t, c in n.items() if t in steps}
    # Trait principal : celui que ces plateaux poussent le plus, parmi ceux de la compo.
    seen = {t: k for t, k in tr.items() if active.get(t, 0) > 1}
    main = max(seen, key=lambda t: (active[t] * seen[t], t)) if seen else champs[carry]["traits"][0]
    units.sort(key=lambda u: (champs[u]["stats"]["range"] > 2, u == carry))
    return {"id": "auto-" + carry.replace("DA_", "").replace("19", "").strip("_").lower(), "auto": True,
            "carry": carry, "units": units, "items": items, "trait": main, "traitN": active.get(main, 0),
            "name": traits[main]["name"] + " " + champs[carry]["name"].split(" (")[0],
            "levels": ramp(units, carry, freq, champs, steps)}


def assign(units, comps):
    """Compo la plus proche d'un plateau, ou None : un plateau ne compte que pour une seule compo."""
    best = None
    for c in comps:
        if matches(units, c):
            k = (sum(u in units for u in c["units"]), len(units[c["carry"]][1]), units[c["carry"]][0])
            if best is None or k > best[0]:
                best = (k, c)
    return best and best[1]


def discover(boards, game, comps):
    """Compos fréquentes absentes de la liste écrite à la main."""
    rest = [b for b in boards if not assign(b[1], comps)]
    found = []
    for group in clusters(rest):
        c = describe(group, game)
        if not c:
            continue
        shared = lambda o: len(set(o["units"]) & set(c["units"]))
        if any(shared(o) >= (6 if o["carry"] == c["carry"] else 7) for o in comps + found):
            continue
        n = sum(o["carry"] == c["carry"] for o in found)     # groupes triés du plus joué au moins joué
        c["id"] += "-%d" % (n + 1) if n else ""
        # Un second porteur bien équipé n'est pas une nouvelle compo : la majorité des plateaux doit être inédite.
        mine = [b for b in boards if matches(b[1], c)]
        if sum(assign(b[1], comps + found) is None for b in mine) * 2 >= len(mine):
            found.append(c)
    while True:     # retire les compos trop rares une fois chaque plateau attribué
        n = Counter(c["id"] for c in (assign(b[1], comps + found) for b in boards) if c)
        weak = [c for c in found if n[c["id"]] < MIN_GAMES]
        if not weak:
            break
        found.remove(min(weak, key=lambda c: n[c["id"]]))
    champs = {c["id"]: c for c in game["champions"]}
    names = {c["name"] for c in comps}
    for c in found:
        other = next((u for u in list(c["items"])[1:]), None)
        if c["name"] in names and other:
            c["name"] += " et " + champs[other]["name"].split(" (")[0]
        names.add(c["name"])
    return found


VOWEL = "AEIOUYÉÈÊH"


def de(name):
    return ("d'" if name[0].upper() in VOWEL else "de ") + name


def words(a):
    return a[0] if len(a) == 1 else ", ".join(a[:-1]) + " et " + a[-1]


def write_up(c, stars, game):
    """Style de jeu, difficulté et conseils, déduits des étoiles observées et du coût des champions."""
    champs = {x["id"]: x for x in game["champions"]}
    label = {x["id"]: x["name"] for k in ("traits", "items") for x in game[k]}
    name = lambda u: champs[u]["name"].split(" (")[0]
    cost = lambda u: champs[u]["cost"]
    carry = c["carry"]
    three = [u for u in c["units"] if stars.get(u, {}).get("aim") == 3 and (stars[u]["must"] or u == carry)]
    three.sort(key=lambda u: (u != carry, cost(u)))
    tank = next((u for u in list(c["items"])[1:] if champs[u]["role"].endswith("Tank")), None)
    if three:
        lv = min(8, max(6 if cost(u) <= 2 else cost(u) + 4 for u in three))
        late = [name(u) for u in c["units"] if u not in c["levels"][str(lv)]]
        goal = words([name(u) for u in three[:4]])
        c["style"], c["level"] = "Relances lentes (niveau %d)" % lv, "Facile" if lv == 6 else "Moyen"
        c["plan"] = ["Début : garde les copies %s qui passent. Pose tes tanks devant, même à 1 étoile." % words([de(name(u)) for u in three[:4]]),
                     "Milieu : monte au niveau %d, reste au-dessus de 50 PO et dépense seulement le surplus en relances pour viser %s à 3 étoiles." % (lv, goal),
                     "Fin : une fois ces 3 étoiles obtenus, monte de niveau" + (" pour ajouter %s." % words(late[:4]) if late else ".")]
        win = "%s à 3 étoiles avec ses 3 objets" % name(carry)
        rest = [name(u) for u in three if u != carry]
        win += ", avec %s à 3 étoiles" % words(rest[:3]) if rest else ""
    else:
        lv = 9 if cost(carry) >= 5 else 8
        early = [name(u) for u in c["levels"]["5"]]
        key = [carry] + [u for u in c["units"] if u != carry and cost(u) == 4 and stars.get(u, {}).get("aim", 1) >= 2][:2]
        top = [name(u) for u in c["units"] if cost(u) == 5 and u not in key]
        c["style"], c["level"] = "Niveau %d rapide" % lv, "Difficile" if lv == 9 else "Moyen"
        two = stars.get(carry, {}).get("aim", 1) >= 2
        c["plan"] = ["Début : joue ton plateau le plus solide, par exemple %s, et fais des intérêts." % words(early),
                     "Milieu : préserve tes PV et ton or pour atteindre le niveau %d." % lv,
                     "Fin : relance au niveau %d pour %s" % (lv, words([name(u) for u in key])) + (", puis ajoute %s." % words(top[:3]) if top else ".")]
        win = "%s%s avec 3 objets" % (name(carry), " à 2 étoiles" if two else "")
    c["why"] = "%s porte les dégâts, avec %d champions %s sur le plateau." % (name(carry), c["traitN"], label[c["trait"]]) if c["traitN"] > 1 else "%s porte les dégâts." % name(carry)
    c["win"] = [win] + (["Des objets de tank sur %s pour tenir devant" % name(tank)] if tank else []) + (["Le trait %s actif au palier %d" % (label[c["trait"]], c["traitN"])] if c["traitN"] > 1 else [])
    c["avoid"] = ["Deux autres joueurs achètent déjà des %s" % name(carry)]
    if c["items"][carry]:
        c["avoid"].append("Tu n'as aucun composant pour fabriquer : %s" % label[c["items"][carry][0]])
    c["stars"] = {}
    return c
