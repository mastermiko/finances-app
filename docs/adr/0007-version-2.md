# 0007 — Version 2 : charges fixes, mise à jour sans perte, CSV et JSON seuls

- Statut : accepté
- Date : 2026-12-24

## Contexte

La version 1 remplaçait un classeur précis. Ses budgets par enveloppe étaient peu utilisés : la plupart des gens notent des montants fixes qui reviennent, sans date, et ajoutent la date quand ils en ont besoin. Des utilisateurs ont des données dans leur navigateur et ne les ont jamais exportées.

## Décision

1. **Une charge fixe est une récurrence sans date.** Pas de nouvelle table : `Recurrence.undated` vaut vrai par défaut et chaque mois reçoit une opération `planned` (« à payer »), qui devient `cleared` (« payée ») quand on la coche. Soldes, analyses, corbeille et export continuent de fonctionner sans cas particulier. Trois champs s’ajoutent : `variableAmount`, `skippedPeriods`, `settleAtPeriodEnd`.
2. **Reste à dépenser** = revenus − charges fixes (payées ou non) − autres dépenses − épargne, sur les comptes hors épargne. Calculé, jamais stocké (`domain/charges`). Le report du mois précédent est un réglage (`carryOver`).
3. **Les enveloppes deviennent des plafonds facultatifs** (`showCaps`). La table `budgets` est inchangée.
4. **Une migration ne fait qu’ajouter.** `planMigration` refuse toute migration qui retire, crée ou renomme. Seuls les enregistrements qui changent sont écrits, dans la même transaction que le numéro de version ; les opérations ne sont jamais réécrites. Une copie complète est prise avant et n’est jamais effacée d’office. Les réglages ajoutés gardent ce que la personne voyait : plafonds affichés s’il y en avait, report conservé sinon, aucune récurrence existante validée d’office en fin de mois.
5. **Lecture tolérante.** Un onglet resté en version 1 peut encore écrire un enregistrement sans les nouveaux champs : `data/complete.ts` les complète à la lecture.
6. **CSV et JSON seuls.** Les lecteurs XLSX, OFX et QIF et l’export XLSX sont retirés, avec `fast-xml-parser`. Le CSV est le seul format que toutes les banques proposent.

## Conséquences

- L’adresse, le nom de la base et celui du dépôt ne changent pas : IndexedDB est liée à l’origine.
- Revenir à la version 1 après la mise à jour n’est pas prévu ; la copie d’avant se télécharge dans Paramètres → Sauvegardes et reste lisible par la version 1.
