# 0005 — Stratégie de tests

- Statut : accepté
- Date : 2026-10-23

- **Unitaires (Node)** : domaine, IO, données (fake-indexeddb). Propriétés fast-check sur l’arithmétique des montants, les dates civiles, les soldes reportés et le tri.
- **Composants (jsdom)** : l’application complète rendue sur une base IndexedDB simulée et un routeur en mémoire, parcourue avec Testing Library et user-event. Seuils : 90 % des lignes de `domain/` et `io/`, 70 % de `features/` et `ui/`.
- **Mise à jour des données** : jeux gelés de chaque version sous `src/test/fixtures/migrations/`, jamais régénérés. `src/data/upgrade.test.ts` vérifie que chaque enregistrement est conservé, y compris interruption, stockage plein, élément abîmé et deux onglets ; `e2e/upgrade.spec.ts` rejoue la mise à jour dans Chromium, Firefox et WebKit.
- **E2E (Playwright)** sur le build de production : saisie, modification, suppression annulée, premier lancement, charges cochées, import d’un relevé, mise à jour depuis la version 1, aller-retour export / import octet pour octet, hors ligne, accessibilité axe (clair et sombre), absence de défilement horizontal de 320 à 1 920 px et d’erreur console (CSP, Trusted Types, chargement de chunk), volume 50 000 opérations (projet Playwright `volume`, exécuté seul).
