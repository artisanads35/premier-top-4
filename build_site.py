#!/usr/bin/env python3
"""Prépare le dossier site/ à mettre en ligne : python3 build_site.py [adresse publique]

La clé Riot et la base des parties n'y entrent jamais ; la construction s'arrête si une clé est trouvée.
"""
import json
import os
import re
import shutil
import sys
import time

from update import ROOT

SITE = os.path.join(ROOT, "site")
CSP = ("default-src 'self'; img-src 'self' https://raw.communitydragon.org; base-uri 'none'; form-action 'self'")


def secrets():
    out = []
    try:
        with open(os.path.join(ROOT, ".env"), encoding="utf-8") as f:
            out = [l.partition("=")[2].strip().strip("\"'") for l in f if re.match(r"\s*\w*KEY\w*\s*=", l)]
    except OSError:
        pass
    return [s.encode() for s in out + [os.environ.get("RIOT_API_KEY", "")] if len(s) > 8]


def build(url=""):
    shutil.rmtree(SITE, ignore_errors=True)
    shutil.copytree(os.path.join(ROOT, "app"), SITE, ignore=shutil.ignore_patterns(".*", "*.tmp"))
    os.makedirs(os.path.join(SITE, "api"))
    with open(os.path.join(SITE, "api", "status"), "w") as f:
        json.dump({"data": "", "stats": "", "checked": int(time.time())}, f)
    page = os.path.join(SITE, "index.html")
    with open(page, encoding="utf-8") as f:
        html = f.read()
    # Un site statique n'envoie pas l'en-tête de sécurité du serveur local : on le met dans la page.
    head = '<meta charset="utf-8">\n<meta http-equiv="Content-Security-Policy" content="%s">' % CSP
    if url:
        url = url.rstrip("/") + "/"
        if not re.match(r"^https://[\w./-]+$", url):
            sys.exit("Adresse invalide : " + url)
        head += '\n<meta property="og:url" content="%s">\n<meta property="og:image" content="%sicons/icon-512.png">' % (url, url)
    assert html.count('<meta charset="utf-8">') == 1
    with open(page, "w", encoding="utf-8") as f:
        f.write(html.replace('<meta charset="utf-8">', head))
    bad, size, keys = [], 0, secrets()
    for d, _, names in os.walk(SITE):
        for n in names:
            p = os.path.join(d, n)
            with open(p, "rb") as f:
                raw = f.read()
            size += len(raw)
            if re.search(rb"RGAPI-[\w-]{8,}", raw) or any(k in raw for k in keys):
                bad.append(p)
    if bad:
        shutil.rmtree(SITE)
        sys.exit("Arrêt : une clé Riot se trouve dans %s" % ", ".join(bad))
    return size


if __name__ == "__main__":
    print("Dossier site/ prêt : %d Ko, aucune clé dedans" % (build(sys.argv[1] if len(sys.argv) > 1 else "") // 1024))
