#!/usr/bin/env python3
"""Lance l'app sur http://localhost:8019 et la garde à jour tant qu'elle tourne."""
import json
import os
import threading
import time
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

import stats
import update

PORT = int(os.environ.get("PORT", "8019"))
DATA_EVERY = 3600        # vérifie s'il y a une nouvelle version du jeu
STATS_EVERY = 3 * 3600   # complète les statistiques Riot
STATUS = {"data": "", "stats": "Aucune clé Riot configurée", "checked": 0}


def keep_fresh():
    next_data = next_stats = 0
    key = None
    while True:
        now = time.time()
        if now >= next_data:
            try:
                changed = update.update()
                STATUS.update(data="", checked=int(now))
                if changed:
                    print("Nouvelles données du jeu installées")
                next_data = now + DATA_EVERY
            except Exception as e:  # on garde les anciennes données et on réessaie
                STATUS["data"] = "Dernière vérification échouée"
                print("Mise à jour impossible :", e)
                next_data = now + 600
        try:
            cfg = stats.config()
            if cfg["key"] != key:
                key, next_stats = cfg["key"], 0
            if key and now >= next_stats:
                next_stats = now + STATS_EVERY
                STATUS["stats"] = "Collecte en cours"
                new, total = stats.run()
                STATUS["stats"] = ""
                print("Statistiques : %d nouvelles parties, %d au total" % (new, total))
            elif not key:
                STATUS["stats"] = "Aucune clé Riot configurée"
        except stats.KeyProblem as e:
            STATUS["stats"] = str(e)
        except Exception as e:
            STATUS["stats"] = "Collecte interrompue"
            print("Statistiques :", type(e).__name__, e)
        time.sleep(30)


class Handler(SimpleHTTPRequestHandler):
    def do_GET(self):
        if self.path == "/api/status":
            body = json.dumps(STATUS).encode()
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
        else:
            super().do_GET()

    def end_headers(self):
        self.send_header("Cache-Control", "no-cache")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Content-Security-Policy",
                         "default-src 'self'; img-src 'self' https://raw.communitydragon.org; base-uri 'none'; form-action 'self'")
        super().end_headers()

    def log_message(self, *args):
        pass


if __name__ == "__main__":
    threading.Thread(target=keep_fresh, daemon=True).start()
    print("App disponible sur http://localhost:%d" % PORT, flush=True)
    ThreadingHTTPServer(("127.0.0.1", PORT), partial(Handler, directory=os.path.join(update.ROOT, "app"))).serve_forever()
