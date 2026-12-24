# Formats de fichiers

Tous les fichiers sont lus et écrits dans le navigateur (Web Worker). Rien n’est envoyé sur le réseau.

## Sauvegarde JSON — format de référence (`finances_AAAA-MM-JJ_HHmm.json`)

Schéma : [`export-format.schema.json`](./export-format.schema.json) (JSON Schema 2020-12, généré depuis les schémas Zod par `pnpm schema`). Exemple fictif : [`demo/finances-demo.json`](./demo/finances-demo.json).

```jsonc
{
  "format": "finances-app",
  "schemaVersion": 2,
  "appVersion": "2.0.0",
  "exportedAt": "2026-10-23T08:00:00.000Z",
  "checksum": "sha256-…",          // SHA-256 du JSON canonique de "data"
  "data": {
    "accounts": [ … ], "categories": [ … ], "operations": [ … ],
    "budgets": [ … ], "recurrences": [ … ], "rules": [ … ], "tags": [ … ],
    "goals": [ … ], "importBatches": [ … ], "settings": { … }
  }
}
```

- En-tête en premier, puis une entité par ligne : le fichier reste lisible et un `diff` entre deux sauvegardes montre les opérations changées.
- Tableaux triés par identifiant, clés dans un ordre canonique : export → import dans un navigateur vide → export donne un fichier **identique octet pour octet** (hors `exportedAt`).
- Montants en unités mineures entières (`amountMinor: -1250` = −12,50 €), dates civiles `AAAA-MM-JJ` sans fuseau, horodatages ISO 8601 UTC, identifiants UUID v7.
- Aucune valeur dérivée (solde, total, pourcentage, report) n’est stockée.
- Version 2 du format : les récurrences ont `variableAmount`, `skippedPeriods` et `settleAtPeriodEnd` ; les réglages ont `showCaps` et `carryOver`. Aucun champ n’a été renommé ni retiré : un fichier de version 1 est complété à l’import. `importBatches[].source` garde les valeurs `xlsm`, `xlsx`, `ofx` et `qif` pour l’historique des anciens imports.
- À l’import : vérification du format, de la version, de la somme de contrôle (avertissement si elle diffère), validation de chaque entité, migration si le fichier est plus ancien, refus s’il est plus récent. Deux modes : _remplacer_ (sauvegarde automatique prise avant) ou _fusionner_ (par identifiant, la version modifiée le plus récemment l’emporte).

## Sauvegarde chiffrée (`.finances.enc`)

Enveloppe JSON autour de la sauvegarde ci-dessus :

```jsonc
{
  "format": "finances-app-encrypted",
  "version": 1,
  "kdf": { "name": "PBKDF2", "hash": "SHA-256", "iterations": 600000, "salt": "<base64, 16 o>" },
  "cipher": { "name": "AES-GCM", "iv": "<base64, 12 o>" },
  "data": "<base64 : AES-GCM 256 du JSON de sauvegarde>",
}
```

L’en-tête `{format, version}` est authentifié (données associées AES-GCM). Le mot de passe n’est jamais stocké ; s’il est perdu, le fichier est irrécupérable.

## CSV des opérations

RFC 4180, UTF-8 avec BOM, séparateur `;`, décimale `,`, fins de ligne CRLF, dates ISO `AAAA-MM-JJ` (s’ouvre directement dans Excel et LibreOffice en français). Les textes commençant par `=`, `+`, `-`, `@`, tabulation ou retour chariot sont préfixés d’une apostrophe (injection de formules).

| Colonne                                        | Contenu                                      |
| ---------------------------------------------- | -------------------------------------------- |
| Date                                           | `AAAA-MM-JJ`, vide pour une charge sans date |
| Période                                        | `AAAA-MM` (mois budgétaire)                  |
| Montant                                        | signé, `-12,50`                              |
| Devise                                         | ISO 4217                                     |
| Type                                           | Dépense, Revenu, Virement                    |
| Catégorie, Catégorie parente                   | noms                                         |
| Libellé, Compte, Tags (séparés par `, `), Note | texte                                        |
| Statut                                         | Validée, Prévue                              |
| Expression                                     | calcul saisi (`12,50+7,30`)                  |
| Identifiant, Groupe virement                   | UUID                                         |
| Créé le, Modifié le                            | ISO 8601                                     |

Ce fichier se réimporte sans configuration (en-têtes reconnus) ; les identifiants évitent les doublons.

## Relevés bancaires CSV

- Séparateur, encodage, format de date et colonnes sont détectés, puis confirmés dans un écran de correspondance (montant unique ou colonnes débit / crédit). La correspondance est mémorisée par banque (signature des en-têtes).
- Doublons : même date, même montant, même libellé normalisé et même compte → décochés par défaut dans l’aperçu. Une charge fixe déjà cochée avec un montant proche compte aussi comme doublon.
- Une ligne qui correspond à une charge encore à payer la marque payée, avec sa date et son montant réels, au lieu d’ajouter une dépense. L’annulation de l’import remet la charge à payer.
- Les fichiers `.xlsx`, `.xls`, `.ods`, `.numbers`, `.ofx`, `.qif` et `.pdf` ne sont pas lus : l’écran explique comment obtenir un CSV.

## Sauvegardes automatiques

Prises avant chaque import, migration, restauration et réinitialisation ; 5 conservées, plus celle de la dernière mise à jour des données, jamais effacée d’office, compressées (gzip) dans une base IndexedDB séparée (`finances-backups`). Elles se téléchargent au format JSON ci-dessus.
