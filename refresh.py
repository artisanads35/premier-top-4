#!/usr/bin/env python3
"""Mise à jour de la version en ligne, lancée par GitHub toutes les 3 heures.

keep/ est conservé d'une exécution à l'autre : dernières données du jeu et dernières statistiques.
En cas de panne (clé expirée, source injoignable), le site garde les dernières données valables.
"""
import os
import shutil
import sys
import time

import build_site
import stats
import update
from update import ROOT, read_json

KEEP = os.path.join(ROOT, "keep")
DATA = os.path.join(ROOT, "app", "data")
DAY = 86400


def better(new, old, now=None):
    """Une collecte qui redémarre de zéro ne doit pas remplacer un échantillon plus solide et encore récent."""
    n, o = new.get("matches", 0), old.get("matches", 0)
    age = (now or time.time()) - old.get("updated", 0)
    return n >= min(o, 1000) or (n >= 300 and age > 3 * DAY)


def newest(name):
    """Reprend la version gardée si elle est plus récente que celle du dépôt."""
    kept, here = os.path.join(KEEP, name), os.path.join(DATA, name)
    a, b = read_json(kept, {}), read_json(here, {})
    if a.get("updated", 0) > b.get("updated", 0) and a.get("set", b.get("set")) == b.get("set", a.get("set")):
        shutil.copyfile(kept, here)


def main(url=""):
    os.makedirs(KEEP, exist_ok=True)
    for name in ("game.json", "stats.json"):
        newest(name)
    try:
        print("Données du jeu :", "nouvelle version" if update.update() else "à jour")
    except Exception as e:
        print("::warning::Données du jeu non vérifiées (%s)" % type(e).__name__)
    old = read_json(stats.OUT, {})
    try:
        if not stats.config()["key"]:
            print("::notice::Pas de clé Riot : statistiques inchangées")
        else:
            new, total = stats.run()
            print("Statistiques : %d nouvelles parties, %d au total" % (new, total))
    except stats.KeyProblem as e:
        print("::warning::Statistiques inchangées : %s" % e)
    except Exception as e:
        print("::warning::Collecte interrompue (%s)" % type(e).__name__)
    if old and not better(read_json(stats.OUT, {}), old):
        update.write_json(stats.OUT, old)
        print("Échantillon encore trop petit : les statistiques précédentes sont gardées")
    for name in ("game.json", "stats.json"):
        shutil.copyfile(os.path.join(DATA, name), os.path.join(KEEP, name))
    print("Site prêt : %d Ko" % (build_site.build(url) // 1024))


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else "")
