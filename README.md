# Finances

Application web de gestion de finances personnelles, **local-first** : elle répond à « que me reste-t-il à dépenser ce mois-ci ? » et fonctionne entièrement dans le navigateur, hors ligne, sans compte, sans serveur, sans cookie ni mesure d’audience. Les données restent dans l’IndexedDB de l’appareil ; elles se sauvegardent, se transportent et se restaurent par fichier.

Installable comme une application (PWA) sur iOS, Android, Windows, macOS et Linux.

**Application en ligne : https://mastermiko.github.io/finances-app/** — l’ouvrir sur le téléphone puis l’ajouter à l’écran d’accueil (iPhone : Partager → « Sur l’écran d’accueil » ; Android : menu ⋮ → « Installer l’application »).

## Fonctions

| Domaine       | Ce que fait l’application                                                                                                                                                                                                                 |
| ------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Accueil       | Reste à dépenser (revenus − charges fixes − autres dépenses) avec le détail du calcul et le montant par jour, dépenses jour par jour, charges encore à payer, dépenses par catégorie, soldes, objectifs d’épargne                         |
| Charges fixes | Un nom, un montant, une catégorie : elles reviennent chaque mois, sans date à donner, et se cochent en un geste. Montant variable, mois ignoré, revenus fixes, épargne, propositions tirées des habitudes                                 |
| Saisie        | Quelques secondes (bouton + ou touche **N**), pavé de calcul sur écran tactile, suggestions de libellés, catégories récentes en premier, brouillon conservé, remboursements, virements ; une dépense qui correspond à une charge la coche |
| Opérations    | Liste virtualisée groupée par jour, recherche, filtres conservés dans l’URL, sélection multiple, duplication, corbeille 30 jours, annulation après chaque action                                                                          |
| Plafonds      | Facultatifs, par catégorie ou pour tout le mois, avec report et alertes à 80 % et 100 %                                                                                                                                                   |
| Analyses      | Évolution mensuelle, comparaison de périodes, revenus et dépenses, bilan annuel, libellés fréquents, suivi par tag ; chaque graphique a sa table de données et s’exporte en PNG et CSV                                                    |
| Fichiers      | Relevé CSV de n’importe quelle banque avec détection des doublons, sauvegarde JSON (format de référence) et chiffrée, export CSV ; chaque import est annulable                                                                            |
| Mise à jour   | Aucune donnée perdue, même jamais exportée : copie prise avant, migration en une seule transaction, téléchargement des données possible même si l’application ne démarre pas                                                              |
| Sécurité      | CSP stricte, Trusted Types, aucune requête réseau après le chargement, sauvegardes automatiques locales avant toute opération destructrice                                                                                                |
| Accessibilité | Objectif RGAA 4.1 / WCAG 2.2 AA : clavier, lecteurs d’écran, contrastes vérifiés en clair et en sombre, cibles de 44 px, réduction des animations, sans défilement horizontal de 320 à 1 920 px                                           |
| Langues       | Français et anglais (ICU MessageFormat)                                                                                                                                                                                                   |

Guide d’utilisation intégré : **Paramètres → Aide**.

## Démarrage

Prérequis : Node.js 22.12 ou plus récent (22.x LTS, voir `.nvmrc`) et pnpm 10 (`corepack enable`).

```bash
pnpm install
pnpm dev            # http://localhost:5173
pnpm build          # version de production dans dist/
pnpm preview        # sert dist/ sur http://localhost:4173
```

Pour essayer : **Essayer avec des exemples** au premier lancement, ou 18 mois fictifs avec **Importer → `docs/demo/finances-demo.json`**.

## Déploiement

`dist/` est un site statique autonome (chemins relatifs, routage par `#`) : il se dépose tel quel sur n’importe quel hébergement statique, y compris dans un sous-dossier.

- GitHub Pages : le workflow `.github/workflows/pages.yml` publie l’application à chaque envoi sur `main` (réglage unique : _Settings → Pages → Source : GitHub Actions_). GitHub Pages n’applique pas `public/_headers` : la CSP vient de la balise `<meta>`, HTTPS et HSTS sont fournis par `github.io`.
- Netlify ou Cloudflare Pages : `public/_headers` applique la CSP, HSTS et les autres en-têtes de sécurité ; `netlify.toml` est fourni.
- Autre hébergeur : la CSP est aussi présente en balise `<meta>` ; ajouter les en-têtes de `public/_headers` dans la configuration du serveur si possible (`frame-ancestors` n’est effectif qu’en en-tête).
- Archive de livraison : `pnpm package:zip` produit `dist-zip/finances-vX.Y.Z.zip` et `SHA256SUMS.txt`.

Le service worker met l’application en cache au premier chargement ; une nouvelle version est proposée par un bandeau, jamais appliquée de force.

## Scripts

| Commande                                                                     | Rôle                                                                                            |
| ---------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| `pnpm typecheck`                                                             | TypeScript strict                                                                               |
| `pnpm lint`                                                                  | ESLint (typescript-eslint strict, jsx-a11y strict, aucun texte en dur dans le JSX)              |
| `pnpm depcruise`                                                             | Respect des couches (domaine pur, écrans sans accès direct à IndexedDB, pas de cycle)           |
| `pnpm test` / `pnpm test:coverage`                                           | Tests unitaires et de composants (Vitest) avec seuils de couverture                             |
| `pnpm test:e2e`                                                              | Parcours Playwright sur le build de production (Chromium, Firefox, WebKit, mobiles) et axe-core |
| `pnpm fixture:demo --perf` puis `pnpm exec playwright test --project=volume` | Test de volume 50 000 opérations                                                                |
| `pnpm size`                                                                  | Taille du JavaScript initial (alerte au-delà de 225 kB)                                         |
| `pnpm lhci`                                                                  | Lighthouse CI                                                                                   |
| `pnpm i18n:check`                                                            | Catalogues fr / en complets et ICU valide                                                       |
| `pnpm schema`                                                                | Régénère `docs/export-format.schema.json`                                                       |
| `pnpm storybook`                                                             | Catalogue des composants (`src/ui`)                                                             |
| `pnpm licenses` / `pnpm sbom`                                                | Licences des dépendances, SBOM CycloneDX                                                        |

## Qualité mesurée (version 2.0.0)

| Exigence                                    | Résultat                                                                                                                                                                        |
| ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Mise à jour depuis la version 1             | aucune donnée perdue : jeux gelés, 50 000 opérations, interruption, stockage plein, élément abîmé, deux onglets ; rejoué sur la version 1.0.0 publiée                           |
| Export → import → export                    | identique octet pour octet                                                                                                                                                      |
| Premier écran, téléphone simulé en 4G lente | 2,9 s (objectif 3 s) ; performance 0,92–0,93, accessibilité 1,00, bonnes pratiques 1,00                                                                                         |
| JavaScript initial                          | 198,8 kB gzip en 4 fichiers                                                                                                                                                     |
| 50 000 opérations, Chromium                 | filtrage 38–56 ms, accueil 45–130 ms, export JSON 1,8–2,1 s                                                                                                                     |
| Tests                                       | 262 tests unitaires et de composants ; 32 scénarios dans Chromium (bureau et mobile), rejoués dans Firefox et WebKit en CI, dont axe sans violation grave en clair et en sombre |

## Architecture

```
src/
  domain/    règles métier pures : montants, dates civiles, charges fixes, plafonds, règles, analyses, schémas Zod, migrations
  io/        formats : CSV, JSON, chiffrement — exécutés dans un Web Worker
  data/      IndexedDB (Dexie) : dépôts, sauvegardes automatiques, démarrage et migrations
  ui/        design system : composants accessibles, jetons de couleur clair / sombre
  i18n/      catalogues fr / en, formatage Intl
  features/  écrans : accueil, saisie, opérations, charges, plafonds, analyses, import, paramètres
  app/       démarrage, routage, service worker, Trusted Types
```

Décisions et écarts au cahier des charges : [`docs/adr/`](docs/adr). Formats de fichiers : [`docs/formats.md`](docs/formats.md).

## Données personnelles

Aucune donnée ne quitte l’appareil. Le dépôt ne contient aucune donnée réelle : les tests utilisent des jeux inventés.

## Limites connues

- Verrouillage de l’application et chiffrement des données au repos (SEC-01) : non inclus ; seule la sauvegarde exportée est chiffrable.
- Pièces jointes (ATT-01) : non incluses.
- Synchronisation entre appareils (SYNC-01) : par fichier uniquement (export / import en mode fusion).

## Licence

MIT — voir [`LICENSE`](LICENSE).
