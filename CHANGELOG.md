# Changelog

Format : [Keep a Changelog](https://keepachangelog.com/fr/1.1.0/) ; versions : [SemVer](https://semver.org/lang/fr/). Les entrées suivantes sont générées par Changesets.

## 2.0.2 — 2026-12-27

### Modifié

- Premier écran affiché 0,15 s plus tôt sur un téléphone en 4G lente : la police des titres passe de 41 à 18 kB, sans changement d’apparence.

## 2.0.1 — 2026-12-27

### Corrigé

- Charges fixes : toutes les lignes ouvrent le même menu, avec un interrupteur « Revient chaque mois ». Une ligne saisie à la main devient une charge fixe sans être recopiée, et inversement.
- Une ligne qui ne reviendra pas porte la mention « ce mois-ci seulement ». Elle se coche et se décoche comme les autres.
- Ajouter une charge déjà saisie dans le mois reprend la ligne existante au lieu d’en créer une deuxième.
- Une charge ajoutée depuis un mois à venir commence ce mois-là.

## 2.0.0 — 2026-12-24

L’écran d’accueil répond à une question : que reste-t-il à dépenser ce mois-ci ? Les données de la version 1 sont reprises telles quelles, sans export préalable.

### Ajouté

- **Charges fixes** : un nom, un montant, une catégorie, aucune date à donner. Elles reviennent chaque mois, se cochent en un geste et peuvent recevoir une date après coup. Montant variable demandé au moment de cocher, mois ignoré, arrêt et reprise, revenus fixes, épargne vers un autre compte.
- **Reste à dépenser** : revenus moins charges fixes (payées ou non) moins autres dépenses, avec le détail du calcul, le montant par jour et, au choix, le reste du mois précédent.
- Une dépense saisie ou importée qui correspond à une charge la coche au lieu d’être comptée deux fois.
- Propositions tirées des habitudes : une dépense retrouvée trois mois de suite peut devenir une charge fixe.
- Premier lancement en trois questions, ou avec des exemples qui s’effacent sans toucher aux saisies.
- Pavé de calcul sur écran tactile, « Il restera … à dépenser » pendant la saisie.

### Modifié

- Interface redessinée : quatre écrans et le bouton d’ajout dans la barre du bas, nouvelles polices servies par l’application, thème sombre revu.
- Les budgets deviennent des **plafonds** facultatifs, affichés d’office pour ceux qui en avaient.
- Opérations : les plus récentes d’abord, charges fixes repliées sur une ligne, virement sur une seule ligne.
- Le relevé CSV de n’importe quelle banque est reconnu par ses colonnes ; un fichier de tableur ou un autre format de relevé reçoit la marche à suivre.
- Format de sauvegarde en version 2 ; les fichiers de la version 1 restent lisibles.

### Retiré

- Import `.xlsm`, `.xlsx`, `.ofx`, `.qif` et export `.xlsx` : le CSV et le JSON les remplacent. Les opérations déjà importées sont conservées.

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
