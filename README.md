# Premier Top 4

Application web pour débuter sur Teamfight Tactics : compos, guides par niveau, exercices et recherche.

- **En local** : `python3 serve.py`, puis http://localhost:8019 (Python 3.9 ou plus, aucune dépendance).
- **En ligne** : GitHub met le site à jour toutes les 3 heures (`.github/workflows/site.yml`).
- **Statistiques** : elles demandent une clé Riot. En local, copie `.env.example` en `.env`. En ligne, ajoute le secret `RIOT_API_KEY` dans *Settings > Secrets and variables > Actions*. Sans clé, le site garde ses dernières statistiques.
- **À revoir à chaque patch** : `app/content/` (compos rédigées, chapitres, rangs, carnet et chiffres de `lessons.json`, exercices, notes de patch).

Aucun identifiant de joueur n'est enregistré : seuls les plateaux et les placements le sont.

Premier Top 4 isn't endorsed by Riot Games and doesn't reflect the views or opinions of Riot Games or anyone officially involved in producing or managing Riot Games properties. Riot Games, and all associated properties are trademarks or registered trademarks of Riot Games, Inc.

Données et images du jeu : CommunityDragon.
