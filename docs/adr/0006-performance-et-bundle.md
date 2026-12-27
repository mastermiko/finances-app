# 0006 — Budget de performance et découpage du bundle

- Statut : accepté
- Date : 2026-10-23

## Contexte

Cahier des charges de la version 1 : JavaScript initial < 200 kB compressé, filtrage < 100 ms, tableau de bord < 300 ms, export JSON < 2 s pour 50 000 opérations.

Version 2 : la limite de taille est remplacée par ce que l’utilisateur ressent, un premier écran en moins de 3 s sur un téléphone en 4G lente (Lighthouse, bloquant en CI). La taille n’est plus qu’une alerte.

## Décision

Le premier écran (tableau de bord) ne charge que React, le routeur, Dexie, le catalogue français et le code de lecture. Sont chargés à la demande :

| Chunk                                                                        | Déclencheur                                                          |
| ---------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| Écrans Opérations, Charges, Plafonds, Analyses (ECharts), Import, Paramètres | navigation                                                           |
| Formulaire de saisie                                                         | préchargé 1,5 s après l’affichage, ou à la première ouverture        |
| Schémas Zod (validation des écritures)                                       | préchargés avec le formulaire ; `loadSchemas()` avant toute écriture |
| Catalogue anglais                                                            | choix de la langue                                                   |
| Worker d’import / export (CSV, JSON, chiffrement)                            | premier import ou export                                             |
| Sauvegardes (gzip), export d’urgence                                         | à l’usage                                                            |

- Le premier écran est servi en 4 fichiers JavaScript (7 en version 1) : `vendor` (React, routeur, Dexie, FormatJS), `core` (domaine commun, accès aux réglages, catalogue français) et l’application ; regroupement explicite par `build.rolldownOptions.output.codeSplitting` pour limiter les allers-retours sur les hébergeurs HTTP/1.1.
- L’enregistrement du service worker attend l’événement `load` : le pré-cache (≈ 1,9 Mo) ne concurrence pas le premier affichage.
- Le catalogue de langue et l’ouverture d’IndexedDB se font en parallèle au démarrage.
- La validation des paramètres d’URL n’utilise pas Zod (petits validateurs dans `features/shared/search-params.ts`).
- `package.json` déclare `sideEffects` : les barils (`@/data`, `@/domain/model`) n’entraînent plus de modules inutilisés. Les modules qui s’exécutent au chargement (`echarts.ts`, `schemas.ts`, worker, CSS) y sont listés.
- `pnpm size` (`scripts/check-bundle-size.mjs`) parcourt le graphe d’imports statiques depuis `dist/index.html` et signale un dépassement de 225 kB gzip, sans échouer.
- Mesures User Timing (`finances:filter`, `finances:derive`, `finances:dashboard`) lues par le test de volume.

## Résultats de la version 2 (Chromium, conteneur 2 vCPU)

| Mesure                                                | Version 1     | Version 2     | Objectif        |
| ----------------------------------------------------- | ------------- | ------------- | --------------- |
| Premier écran, téléphone simulé en 4G lente (LCP)     | 2,6–2,7 s     | 2,9 s         | < 3 s           |
| JavaScript initial                                    | 194,7 kB gzip | 198,8 kB gzip | alerte à 225 kB |
| Filtrage + tri + totaux, 50 000 opérations            | 62 ms         | 38–56 ms      | < 100 ms        |
| Accueil (calculs partagés + rendu), 50 000 opérations | 107 ms        | 45–130 ms     | < 300 ms        |
| Export JSON 50 000 opérations (26 Mo)                 | 1,7–1,8 s     | 1,8–2,1 s     | < 2 s           |

Lighthouse (mobile simulé : 4G lente, processeur ×4, premier lancement, navigateur en français, 3 exécutions) : performance 0,92–0,93, accessibilité 1,00, bonnes pratiques 1,00, TBT 65–105 ms, CLS 0. Les 0,2–0,3 s de plus que la version 1 viennent des deux polices (62 kB) et de l’écran de premier lancement. Aux lancements suivants, tout vient du service worker.

## Conséquences

- La première saisie peut attendre le chargement du formulaire si elle a lieu dans la seconde qui suit l’ouverture (fichiers servis par le service worker : quelques millisecondes).
- Version 2.0.2 : police des titres réduite à la graisse et aux caractères utilisés (`scripts/subset-fonts.py`), premier écran à 2,8 s, soit 0,2 s de marge. Autres pistes : messages ICU précompilés (supprime l’analyseur ICU, ≈ 15 kB gzip, et l’analyse à l’exécution), catalogue découpé par écran, CSS critique en ligne (nécessite une empreinte dans la CSP).
