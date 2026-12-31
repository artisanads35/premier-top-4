"""Vérifie le calcul des statistiques sur des parties fictives : python3 -m unittest"""
import os
import re
import unittest

import time

from stats import KEEP_DAYS, aggregate, norm, slim, star_goals, window_start
from update import ROOT, clean, patch_since, read_json


class T(unittest.TestCase):
    def test_aggregate(self):
        g = read_json(os.path.join(ROOT, "app", "data", "game.json"))
        comps = read_json(os.path.join(ROOT, "app", "content", "comps.json"))["comps"]
        ashe = next(c for c in comps if c["id"] == "colosse-ashe")
        units = [{"character_id": u, "tier": 2, "itemNames": ashe["items"].get(u, [])} for u in ashe["units"]]
        parts = [{"placement": p, "puuid": "secret", "traits": [{"name": "DA_Juggernaut19", "num_units": 5, "tier_current": 2}],
                  "units": units if p in (1, 5) else []} for p in range(1, 9)]
        boards = slim({"info": {"participants": parts}})
        self.assertNotIn("secret", str(boards))
        s = aggregate(boards * 40, g, comps)
        want = {"games": 80, "win": 50.0, "top4": 50.0, "avg": 3.0}
        self.assertEqual({k: s["comps"]["colosse-ashe"][k] for k in want}, want)
        self.assertEqual(s["comps"]["colosse-ashe"]["stars"][ashe["carry"]]["aim"], 2)
        self.assertEqual({k: s["champions"][ashe["carry"]][k] for k in want}, want)
        self.assertEqual({k: s["items"]["DA_InfinityEdge"][k] for k in want}, want)
        self.assertEqual(s["traits"]["DA_Juggernaut19"]["win"], 12.5)
        self.assertEqual([c["id"] for c in s["champions"][ashe["carry"]]["comps"]], ["colosse-ashe"])   # lien vers une vraie fiche
        self.assertEqual(s["unknown"], {})

    def test_holders_and_heroes(self):
        g = read_json(os.path.join(ROOT, "app", "data", "game.json"))
        hero = next(h for h in read_json(os.path.join(ROOT, "app", "content", "heroes.json")) if h["champion"] == "DA_Olaf19")
        art = "DA_Artifact_RapidFireCannon"
        def board(p, items):
            return {"p": p, "t": [["DA_Pentakill19", 3]], "u": [["DA_Olaf19", 2, items], ["DA_Gnar19", 2, []]], "a": []}
        carry = board(1, ["DA_InfinityEdge", "DA_LastWhisper", art])
        tank = board(8, ["DA_WarmogsArmor", "DA_GargoyleStoneplate", "DA_SpiritVisage"])
        s = aggregate([carry] * 5 + [tank] * 5, g, [], [hero])
        self.assertEqual((s["heroes"][hero["augment"]]["games"], s["heroes"][hero["augment"]]["win"]), (5, 100.0))
        self.assertEqual({i["id"] for i in s["heroes"][hero["augment"]]["items"]}, {"DA_InfinityEdge", "DA_LastWhisper"})
        self.assertEqual([(h["id"], h["games"]) for h in s["items"][art]["holders"]], [("DA_Olaf19", 5)])
        self.assertEqual(s["items"][art]["comps"], [])     # aucun plateau ne correspond à une compo connue

    def test_star_goals(self):
        seen = {"reroll": [(3, 1)] * 19 + [(3, 6)] * 10 + [(2, 3)] + [(2, 7)] * 9,   # 3 étoiles indispensables
                "bonus": [(3, 2)] * 12 + [(2, 3)] * 8 + [(2, 6)] * 8,                # utiles, sans plus
                "inutile": [(3, 2)] * 12 + [(3, 6)] * 12 + [(2, 3)] * 9 + [(2, 6)] * 9,  # fréquents, sans effet
                "rare": [(3, 1)] * 5}                                                # échantillon trop petit
        s = star_goals(seen, {"reroll": 2, "bonus": 2, "inutile": 1, "rare": 2})
        self.assertEqual((s["reroll"]["aim"], s["reroll"]["must"], s["reroll"]["underTop4"]), (3, True, 10.0))
        self.assertEqual((s["bonus"]["aim"], s["bonus"]["must"]), (3, False))
        self.assertEqual(s["inutile"]["aim"], 2)
        self.assertNotIn("rare", s)

    def test_discover(self):
        g = read_json(os.path.join(ROOT, "app", "data", "game.json"))
        comps = read_json(os.path.join(ROOT, "app", "content", "comps.json"))["comps"]
        jax = ["Nasus", "Lillia", "KSante", "Kennen", "Leona", "Vi", "Jax", "Seraphine_INDIE", "Zeri"]
        ids = {norm(c["id"]): c["id"] for c in g["champions"]}
        jax = [ids[norm(x)] for x in jax if norm(x) in ids]
        gear = {ids["jax"]: ["DA_TitansResolve", "DA_SpearOfShojin", "DA_Bloodthirster"]}
        new = [{"p": 1 + i % 8, "t": [["DA_Bodyguard19", 6]], "u": [[u, 3, gear.get(u, [])] for u in jax], "a": []} for i in range(80)]
        old = [{"p": 1, "t": [], "u": [[u, 2, c["items"].get(u) or (["DA_InfinityEdge"] * 3 if u == c["carry"] else [])] for u in c["units"]], "a": []}
               for c in comps for _ in range(50)]
        s = aggregate(new + old, g, comps, [], find=True)
        self.assertEqual([c["carry"] for c in s["found"]], [ids["jax"]])     # seule la compo inconnue est ajoutée
        c = s["found"][0]
        self.assertEqual((s["comps"][c["id"]]["games"], s["comps"][c["id"]]["top4"]), (80, 50.0))
        self.assertEqual([len(c["levels"][str(n)]) for n in range(4, 10)], [min(n, len(jax)) for n in range(4, 10)])
        self.assertEqual(sum(x["games"] for x in s["comps"].values()), 80 + 50 * len(comps))   # un plateau, une compo

    def test_ids(self):
        self.assertEqual(norm("TFT19_Kobuko"), norm("DA_Kobuko19"))

    def test_window(self):
        now = time.time()
        self.assertAlmostEqual(window_start({"since": now - 3600}), now - 3600, delta=2)
        self.assertAlmostEqual(window_start({"since": 0}), now - KEEP_DAYS * 86400, delta=2)
        self.assertEqual(patch_since({"version": "16.24.1", "since": 5}, "16.24.2"), 5)
        self.assertAlmostEqual(patch_since({"version": "16.24.1", "since": 5}, "17.1.1"), now, delta=2)

    def test_clean(self):
        self.assertEqual(clean("@A*100@% de <b>PV</b><br>fin", {"a": 0.15}), "15% de PV\nfin")



class Texte(unittest.TestCase):
    def test_codes_internes_retires(self):
        from update import clean
        self.assertEqual(clean("Gagne 5 PO ({Set19.X.Y}X XP).{Augment.Variant.Z}", {}), "Gagne 5 PO.")

    def test_better(self):
        from refresh import better
        now = 10 ** 9
        old = {"matches": 1800, "updated": now - 3600}
        self.assertFalse(better({"matches": 400}, old, now))                       # collecte repartie de zéro
        self.assertTrue(better({"matches": 1100}, old, now))
        self.assertTrue(better({"matches": 400}, {**old, "updated": now - 4 * 86400}, now))   # ancien relevé dépassé
        self.assertFalse(better({"matches": 50}, {**old, "updated": now - 4 * 86400}, now))
        self.assertTrue(better({"matches": 10}, {}, now))

    def test_clean_key(self):
        from stats import KeyProblem, clean_key
        k = "RGAPI-" + "0" * 8 + "-0000" * 3 + "-" + "0" * 12
        for raw in (k, k + "\n", '"%s"' % k, "RIOT_API_KEY=" + k, "  %s " % k):
            self.assertEqual(clean_key(raw), k)
        self.assertEqual(clean_key(" "), "")
        with self.assertRaises(KeyProblem) as c:
            clean_key("mot-de-passe-secret")
        self.assertNotIn("secret", str(c.exception))

    def test_lessons(self):
        """Chaque chapitre renvoie à des éléments qui existent, et chaque quiz a une bonne réponse."""
        g = read_json(os.path.join(ROOT, "app", "data", "game.json"))
        d = read_json(os.path.join(ROOT, "app", "content", "lessons.json"))
        train = read_json(os.path.join(ROOT, "app", "content", "training.json"))
        comps = {c["id"]: c for c in read_json(os.path.join(ROOT, "app", "content", "comps.json"))["comps"]}
        ids = {k: {o["id"] for o in g[s]} for k, s in (("champion", "champions"), ("trait", "traits"), ("objet", "items"))}
        kinds = {e["kind"] for e in train["exercises"]} | {"tout"}
        names = [x["id"] for x in d["lessons"]]
        self.assertEqual(len(names), len(set(names)))
        for x in d["lessons"]:
            self.assertIn(x["face"], ids["champion"], x["id"])
            self.assertLess(x["step"], len(d["steps"]))
            self.assertIn(x.get("train", "tout"), kinds)
            self.assertTrue(set(x["sources"]) <= set(d["sources"]), x["id"])
            for q in x["quiz"]:
                self.assertLess(q["ok"], len(q["a"]))
            for kind, i in re.findall(r"\[\[(\w+):(\w+)\]\]", str(x["blocks"])):
                self.assertIn(i, ids[kind], x["id"])
            for b in x["blocks"]:
                if b.get("w") == "board":
                    self.assertTrue(set(b["at"].values()) <= ids["champion"] and all(0 <= int(k) < 28 for k in b["at"]))
                if b.get("w") == "comp":
                    self.assertIn(str(b["level"]), comps[b["id"]]["levels"])
        self.assertTrue(all(w.get("l", names[0]) in names for w in d["glossary"]))
        # Rangs, diagnostic et carnet : chaque renvoi existe, et la répartition fait bien 100 %.
        self.assertEqual({x["step"] for x in d["lessons"]}, set(range(len(d["steps"]))))
        self.assertEqual([x["step"] for x in d["lessons"]], sorted(x["step"] for x in d["lessons"]))
        for r in d["ranks"]["list"]:
            self.assertTrue(set(r["lessons"]) <= set(names) and r["train"] in kinds and r["tier"] < len(d["steps"]), r["id"])
        for k in ("share", "euw"):
            self.assertAlmostEqual(sum(r[k] for r in d["ranks"]["list"]), 100, delta=1, msg=k)
        self.assertTrue(all(set(x["l"]) <= set(names) for x in d["ranks"]["diag"]))
        self.assertTrue(set(d["ranks"]["sources"]) <= set(d["sources"]))
        self.assertTrue(all(x["l"] in names and x["k"] in d["notebook"]["kinds"] for x in d["notebook"]["tips"]))
        self.assertEqual(len({x["t"] for x in d["notebook"]["tips"]}), len(d["notebook"]["tips"]))
        for n, odds in d["rules"]["odds"].items():
            self.assertEqual(sum(odds), 100, n)

    def test_exercises(self):
        g = read_json(os.path.join(ROOT, "app", "data", "game.json"))
        d = read_json(os.path.join(ROOT, "app", "content", "training.json"))
        champs, items = {c["id"] for c in g["champions"]}, {i["id"] for i in g["items"]}
        for e in d["exercises"]:
            self.assertIn(e["source"], d["sources"], e["id"])
            self.assertTrue({u[0] for u in e["board"] + e["bench"]} <= champs, e["id"])
            self.assertTrue(set(e["components"]) | {i for u in e["board"] for i in u[2]} <= items, e["id"])
            self.assertLessEqual(len(e["board"]), e["level"], e["id"])
            if e["kind"] != "boutique":
                self.assertEqual(sum(o["verdict"] == "buy" for o in e["options"]), 1, e["id"])


if __name__ == "__main__":
    unittest.main()
