# Changelog

Format : [Keep a Changelog](https://keepachangelog.com/fr/1.1.0/) ; versions : [SemVer](https://semver.org/lang/fr/). Les entrées suivantes sont générées par Changesets.

## 1.1.0 — 2026-12-24

Prépare la version 2 : une mise à jour ne peut plus faire perdre de données. Le format des données ne change pas.

### Ajouté

- « Télécharger mes données » sur l’écran d’échec au démarrage : lecture directe du navigateur, sans mise à jour préalable.
- « Exporter avant » dans le bandeau de nouvelle version.
- Un onglet resté dans une version plus ancienne que les données s’arrête et demande de recharger.
- Confirmation avant de supprimer une sauvegarde locale.

### Corrigé

- Safari en navigation privée : recharger la page effaçait les opérations saisies.
- La mise à jour des données et leur numéro de version sont écrits en une seule fois, sans jamais réécrire les opérations.
- Un élément abîmé ne bloque plus la mise à jour, ni la restauration d’une sauvegarde.
- Stockage plein : le message donne la vraie cause et permet de continuer après téléchargement.
- La sauvegarde faite avant une mise à jour garde son format d’origine et n’est plus effacée par les suivantes.

## 1.0.0 — 2026-10-23

Première version publique.

### Ajouté

- Saisie rapide avec calcul dans le montant, suggestions, brouillon, virements, remboursements, charges sans date.
- Liste des opérations : recherche, filtres dans l’URL, sélection multiple, corbeille, annulation.
- Budgets par catégorie et global avec report, reconduction et alertes.
- Tableau de bord et analyses avec tables de données et exports PNG / CSV.
- Récurrences, règles de catégorisation, tags, objectifs d’épargne, comptes multiples.
- Import du classeur Finances `.xlsm` avec contrôle des soldes F2, relevés CSV / OFX / QIF, sauvegarde JSON de référence et chiffrée, exports CSV / XLSX, annulation d’import.
- Sauvegardes automatiques locales, migrations de schéma, journal d’erreurs local.
- PWA hors ligne, CSP stricte et Trusted Types, français et anglais, thème clair / sombre, accessibilité RGAA / WCAG 2.2 AA.
