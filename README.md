# Premier Top 4

Application web pour débuter sur Teamfight Tactics : compos, exercices, copilote de partie et recherche.

- **En local** : `python3 serve.py`, puis http://localhost:8019 (Python 3.9 ou plus, aucune dépendance).
- **En ligne** : GitHub met le site à jour toutes les 3 heures (`.github/workflows/site.yml`).
- **Statistiques** : elles demandent une clé Riot. En local, copie `.env.example` en `.env`. En ligne, ajoute le secret `RIOT_API_KEY` dans *Settings > Secrets and variables > Actions*. Sans clé, le site garde ses dernières statistiques.
- **À revoir à chaque patch** : `app/content/` (compos rédigées, exercices, notes de patch).

Aucun identifiant de joueur n'est enregistré : seuls les plateaux et les placements le sont.

Projet de fan, non approuvé par Riot Games et ne reflétant pas ses opinions. Teamfight Tactics et Riot Games sont des marques de Riot Games, Inc. Données et images du jeu : CommunityDragon.
