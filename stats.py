#!/usr/bin/env python3
"""Calcule les statistiques à partir de l'API officielle Riot -> app/data/stats.json.

Usage : python3 stats.py            (nécessite RIOT_API_KEY dans .env)
        python3 stats.py --max 100  (limite le nombre de nouvelles parties)

Aucun identifiant de joueur n'est enregistré : seuls les plateaux et les placements le sont.
"""
import json
import os
import random
import re
import sqlite3
import sys
import time
import urllib.error
import urllib.request
from collections import Counter, defaultdict

from discover import assign, discover, write_up
from update import ROOT, read_json, write_json

DB = os.path.join(ROOT, "data", "matches.db")
OUT = os.path.join(ROOT, "app", "data", "stats.json")
RANKED = 1100
DELAY = 1.25          # clé de développement : 100 requêtes / 2 minutes
KEEP_DAYS = 14
MIN_COMP = 30         # échantillon minimal pour une compo détectée


class KeyProblem(Exception):
    pass


def clean_key(raw):
    """Retrouve la clé même collée avec des guillemets, des espaces ou « RIOT_API_KEY= » devant."""
    if not raw.strip():
        return ""
    m = re.search(r"RGAPI-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}", raw, re.I)
    if not m:   # on décrit le problème sans montrer la valeur
        raise KeyProblem("La valeur enregistrée n'est pas une clé Riot complète (%d caractères, 42 attendus, %s par RGAPI-)" % (
            len(raw.strip()), "commence" if raw.strip().startswith("RGAPI-") else "ne commence pas"))
    return m.group(0)


def config():
    env = {}
    try:
        with open(os.path.join(ROOT, ".env"), encoding="utf-8") as f:
            for line in f:
                k, sep, v = line.strip().partition("=")
                if sep and not k.startswith("#"):
                    env[k.strip()] = v.strip().strip("\"'")
    except OSError:
        pass
    env = {**{k: v for k, v in os.environ.items() if k.startswith("RIOT_")}, **{k: v for k, v in env.items() if v}}
    cfg = {"key": clean_key(env.get("RIOT_API_KEY", "")), "platform": env.get("RIOT_PLATFORM") or "euw1",
           "region": env.get("RIOT_REGION") or "europe"}
    for k in ("platform", "region"):
        if not re.match(r"^[a-z0-9]+$", cfg[k]):
            raise KeyProblem("Valeur invalide pour RIOT_%s dans .env" % k.upper())
    return cfg


def call(cfg, host, path, tries=4):
    url = "https://%s.api.riotgames.com%s" % (host, path)
    for attempt in range(tries):
        time.sleep(DELAY)
        req = urllib.request.Request(url, headers={"X-Riot-Token": cfg["key"], "User-Agent": "tft-starter-app"})
        try:
            with urllib.request.urlopen(req, timeout=30) as r:
                return json.loads(r.read().decode("utf-8"))
        except urllib.error.HTTPError as e:
            if e.code in (401, 403):
                body = e.read(300)
                if b"error code: 10" in body:
                    raise KeyProblem("Accès bloqué par le pare-feu de Riot (la clé n'est pas en cause)")
                said = re.search(rb'"message"\s*:\s*"([\w .,-]{1,60})"', body)
                raise KeyProblem("Clé Riot refusée ou expirée (réponse %d%s)" % (e.code, " : " + said.group(1).decode() if said else ""))
            if e.code == 404:
                return None
            if e.code == 429:
                time.sleep(int(e.headers.get("Retry-After") or 10) + 1)
            elif e.code >= 500:
                time.sleep(3 * (attempt + 1))
            else:
                raise
        except urllib.error.URLError:
            time.sleep(3 * (attempt + 1))
    return None


def db():
    os.makedirs(os.path.dirname(DB), exist_ok=True)
    c = sqlite3.connect(DB)
    c.execute("CREATE TABLE IF NOT EXISTS matches(id TEXT PRIMARY KEY, ts INTEGER, version TEXT, setn INTEGER, boards TEXT)")
    return c


def window_start(game):
    """Début du patch en cours, sans remonter au-delà de KEEP_DAYS.

    L'API masque la version du jeu (« ?.?.?.? ») : on filtre donc par date.
    """
    return max(int(game.get("since") or 0), int(time.time()) - KEEP_DAYS * 86400)


def slim(match):
    """Ne garde que ce qui sert aux statistiques, sans identifiant de joueur."""
    info = match["info"]
    boards = []
    for p in info["participants"]:
        boards.append({
            "p": p["placement"],
            "t": [[t["name"], t.get("num_units", 0)] for t in p.get("traits", []) if t.get("tier_current", 0) > 0],
            "u": [[u["character_id"], u.get("tier", 1), u.get("itemNames") or []] for u in p.get("units", [])],
            "a": p.get("augments") or [],
        })
    return boards


def collect(cfg, setn, since, max_new=400, players=60, progress=None):
    con = db()
    known = {r[0] for r in con.execute("SELECT id FROM matches")}
    entries = []
    for league in ("challenger", "grandmaster", "master"):
        entries += (call(cfg, cfg["platform"], "/tft/league/v1/" + league) or {}).get("entries", [])
    random.shuffle(entries)
    new = 0
    for e in entries[:players]:
        if new >= max_new or not e.get("puuid"):
            continue
        ids = call(cfg, cfg["region"], "/tft/match/v1/matches/by-puuid/%s/ids?count=20&startTime=%d" % (e["puuid"], since)) or []
        for mid in ids:
            if new >= max_new:
                break
            if mid in known:
                continue
            m = call(cfg, cfg["region"], "/tft/match/v1/matches/" + mid)
            known.add(mid)
            if not m:
                continue
            i = m["info"]
            if i.get("tft_set_number") != setn or (i.get("queue_id") or i.get("queueId")) != RANKED:
                continue
            con.execute("INSERT OR IGNORE INTO matches VALUES(?,?,?,?,?)",
                        (mid, i["game_datetime"] // 1000, "", setn, json.dumps(slim(m))))
            con.commit()
            new += 1
            if progress and new % 50 == 0:
                progress()
    con.execute("DELETE FROM matches WHERE ts < ?", (since,))
    con.commit()
    con.close()
    return new


def norm(s):
    """Rapproche les identifiants des parties (TFT19_X) et des données du jeu (DA_X19)."""
    s = re.sub(r"^(TFT\d*|DA)_", "", s or "", flags=re.I)
    s = re.sub(r"^(Item|Augment)_", "", s, flags=re.I)
    return re.sub(r"[^a-z]", "", s.lower())


def star_goals(seen, cost):
    """Étoiles à viser : les plus fréquentes chez les plateaux du top 4.

    « must » : presque tous les top 4 les ont, et les plateaux en dessous finissent rarement dans le top 4.
    """
    out = {}
    for u, rows in seen.items():
        good = Counter(s for s, p in rows if p <= 4)
        if sum(good.values()) < 10:
            continue
        aim = max(good, key=lambda s: (good[s], s))
        rate = lambda a: round(100 * sum(p <= 4 for p in a) / len(a), 1) if a else None
        split = lambda n: ([p for s, p in rows if s >= n], [p for s, p in rows if s < n])
        hit, under = split(aim)
        if aim == 3 and under and rate(hit) < rate(under) + 10:   # 3 étoiles fréquents, mais sans effet visible
            aim = 2
            hit, under = split(aim)
        reach = sum(n for s, n in good.items() if s >= aim) / sum(good.values())
        # Un champion à 1 ou 2 PO à 2 étoiles va de soi : inutile de le signaler.
        must = aim >= 2 and (aim == 3 or cost[u] >= 4) and reach >= .9 and (not under or rate(under) <= 20)
        out[u] = {"aim": aim, "must": must, "games": len(hit), "top4": rate(hit), "under": len(under), "underTop4": rate(under)}
    return out


class Tally:
    __slots__ = ("n", "win", "top4", "sum")

    def __init__(self):
        self.n = self.win = self.top4 = self.sum = 0

    def add(self, p):
        self.n += 1
        self.win += p == 1
        self.top4 += p <= 4
        self.sum += p

    def out(self):
        return {"games": self.n, "win": round(100 * self.win / self.n, 1),
                "top4": round(100 * self.top4 / self.n, 1), "avg": round(self.sum / self.n, 2)}


def aggregate(boards, game, comps, heroes=(), find=False):
    def index(rows):
        d = {}
        for r in rows:
            d.setdefault(norm(r["id"]), r["id"])
            d[r["id"].lower()] = r["id"]
        return lambda x: d.get((x or "").lower()) or d.get(norm(x))

    champ, trait, item, aug = (index(game[k]) for k in ("champions", "traits", "items", "augments"))
    cost = {c["id"]: c["cost"] for c in game["champions"]}
    craft = {i["id"] for i in game["items"] if i["kind"] == "complet" and "Tactician" not in i["id"]}
    uniq = {t["id"] for t in game["traits"] if t["steps"] and t["steps"][-1]["n"] == 1}
    T = {k: defaultdict(Tally) for k in ("champions", "traits", "items", "augments", "comps")}
    champ_items = defaultdict(lambda: defaultdict(Tally))
    unknown = Counter()
    pair = lambda: defaultdict(lambda: defaultdict(Tally))
    holders, item_comps, champ_comps = pair(), pair(), pair()
    hero_all, hero_items, hero_units, hero_comps = defaultdict(Tally), pair(), defaultdict(Counter), pair()
    comp_stars = defaultdict(lambda: defaultdict(list))
    cats = {i["id"]: set(i.get("cats") or []) for i in game["items"]}

    def read(b):
        units = {}
        for cid, tier, items in b["u"]:
            c = champ(cid)
            if not c:
                unknown[cid] += 1
                continue
            its = [x for x in (item(i) for i in items) if x]
            if c not in units or (len(its), tier) > (len(units[c][1]), units[c][0]):
                units[c] = (tier, its)
        return units

    parsed = [(b["p"], read(b), [(trait(n), k) for n, k in b["t"] if trait(n)]) for b in boards]
    found = discover([(p, u, [x for x in t if x[0] not in uniq]) for p, u, t in parsed], game, comps) if find else []
    comps = comps + found

    for b, (p, units, active) in zip(boards, parsed):
        for c, (_, its) in units.items():
            T["champions"][c].add(p)
            for i in set(its):
                champ_items[c][i].add(p)
                holders[i][c].add(p)
        for i in {i for _, its in units.values() for i in its}:
            T["items"][i].add(p)
        for a in {x for x in (aug(a) for a in b["a"]) if x}:
            T["augments"][a].add(p)
        for t, _ in active:
            T["traits"][t].add(p)
        c = assign(units, comps)
        key = c and c["id"]
        if c:
            T["comps"][key].add(p)
            for u in c["units"]:
                if u in units:
                    comp_stars[key][u].append((min(3, units[u][0]), p))
            for i in {i for _, its in units.values() for i in its}:
                item_comps[i][key].add(p)
            for u in units:
                champ_comps[u][key].add(p)
        # L'API ne donne pas les augments : on reconnaît un augment de champion quand un
        # champion normalement tank porte au moins 2 objets offensifs du bon type.
        for h in heroes:
            if h["champion"] not in units:
                continue
            its = units[h["champion"]][1]
            want = {"AD": "Attack", "AP": "Magic"}[h["kind"]]
            if sum(want in cats[i] and "Tank" not in cats[i] for i in its) >= 2:
                a = h["augment"]
                hero_all[a].add(p)
                hero_units[a].update(x for x in units if x != h["champion"])
                for i in {i for i in its if i in craft}:
                    hero_items[a][i].add(p)
                if key:
                    hero_comps[a][key].add(p)

    out = {k: {i: t.out() for i, t in T[k].items()} for k in ("champions", "traits", "items", "augments", "comps")}
    for c, o in out["comps"].items():
        o["stars"] = star_goals(comp_stars[c], cost) if o["games"] >= MIN_COMP else {}
    out["found"] = [write_up(c, out["comps"][c["id"]]["stars"], game) for c in found]
    out["covered"] = round(100 * sum(t.n for t in T["comps"].values()) / len(boards)) if boards else 0
    def top(d, size, least=2):
        """Les plus fréquents ; triés par placement si chacun a un échantillon solide."""
        rows = sorted(((k, t) for k, t in d.items() if t.n >= least), key=lambda x: (-x[1].n, x[1].sum / x[1].n))[:size]
        if rows and all(t.n >= 20 for _, t in rows):
            rows.sort(key=lambda x: x[1].sum / x[1].n)
        return [dict(id=k, **t.out()) for k, t in rows]

    for c, d in champ_items.items():
        # Objets fabricables seulement : les radieux et artefacts ne se choisissent pas.
        ok = {i: t for i, t in d.items() if i in craft}
        best = [(i, t) for i, t in ok.items() if t.n >= max(20, 0.05 * T["champions"][c].n)]
        best.sort(key=lambda x: x[1].sum / x[1].n)
        o = out["champions"][c]
        o["ranked"] = len(best) >= 3
        o["items"] = [dict(id=i, **t.out()) for i, t in best[:6]] if o["ranked"] else top(ok, 4, 3)
        o["comps"] = top(champ_comps[c], 5, 5)
    for i in T["items"]:
        out["items"][i]["holders"] = top(holders[i], 6)
        out["items"][i]["comps"] = top(item_comps[i], 4)
    out["heroes"] = {a: dict(items=top(hero_items[a], 4), units=[u for u, _ in hero_units[a].most_common(8)],
                             comps=top(hero_comps[a], 3), **t.out()) for a, t in hero_all.items()}
    out["unknown"] = dict(unknown.most_common(10))
    return out


def run(max_new=400):
    cfg = config()
    if not cfg["key"]:
        raise KeyProblem("Aucune clé Riot configurée")
    game = read_json(os.path.join(ROOT, "app", "data", "game.json"))
    new = collect(cfg, game["set"], window_start(game), max_new, progress=lambda: publish(cfg, game))
    return new, publish(cfg, game)


def publish(cfg, game):
    comps = read_json(os.path.join(ROOT, "app", "content", "comps.json"))["comps"]
    since = window_start(game)
    con = db()
    rows = con.execute("SELECT ts, boards FROM matches WHERE setn=? AND ts>=?", (game["set"], since)).fetchall()
    con.close()
    if not rows:
        raise KeyProblem("Aucune partie classée trouvée pour ce patch")
    heroes = read_json(os.path.join(ROOT, "app", "content", "heroes.json"), [])
    out = aggregate([b for _, js in rows for b in json.loads(js)], game, comps, heroes, find=True)
    out.update(matches=len(rows), first=min(r[0] for r in rows), last=max(r[0] for r in rows),
               updated=int(time.time()), platform=cfg["platform"])
    write_json(OUT, out)
    return len(rows)


if __name__ == "__main__":
    n = int(sys.argv[sys.argv.index("--max") + 1]) if "--max" in sys.argv else 400
    try:
        print("%d nouvelles parties, %d prises en compte" % run(n))
    except KeyProblem as e:
        sys.exit("Statistiques non calculées : %s" % e)
