# CONDOR PRODUCTION MANAGER

Application ERP industrielle multi-utilisateurs pour **Condor Electronics** (Division Climatisation), destinée à remplacer le suivi Excel par une plateforme centralisée sous **PostgreSQL (Cloud SQL)**, **Drizzle ORM**, **Express**, **React + TypeScript** et **Firebase Authentication**.

---

## 1. Architecture & Modules

- **Tableau de bord exécutif** : 9 KPIs en temps réel (`Production Totale`, `Aujourd'hui`, `Mois`, `Total Arrivage`, `Rest Kit CLIM`, `Plan`, `Écart`, `Taux de Réalisation`, `Repair QTY`), 6 graphiques Recharts, filtres multi-critères et Centre d'Alertes Opérationnelles.
- **Arrivage** : Création de bons d'arrivage multi-Kits (cumulatifs, sans jamais écraser l'historique), recherche BL/BC/Kit/date, correction auditée, import Excel et cumul par Kit.
- **Import MES (.xlsx / .xls / .csv)** : Détection flexible des colonnes, normalisation des lignes (`AC1`, `AC01`, `AC1#`), détection des modèles MES inconnus, détection des doublons sur clé métier (`Work Date + Code MES Brut + Ligne Normalisée`), résolution explicite des conflits (`ADD`, `REPLACE`, `IGNORE`) et rapport d'erreurs téléchargeable en `.xlsx`.
- **Réa par jour** : Suivi journalier et cumul mensuel calculé depuis l'historique, saisie manuelle autorisée, modification avec ajustement différentiel du stock Kit, et fiche analytique par modèle (drill-down).
- **Prod Par Ligne** : Agrégation par ligne (`AC1`, `AC2`, `AC05`, extensible via Paramètres / Modèles & Kits), taux de réalisation et distribution des modèles.
- **État de Rest Kit CLIM** : Grand livre transactionnel (`inventory_transactions`) maintenant les balances **Indoor (-I)** et **Outdoor (-O)** strictement séparées, sans remise à zéro automatique et sans consommation par `Repair QTY`.
- **Plan de Production** : Objectifs journaliers et mensuels stockés séparément avec calcul Plan vs Réalisation.
- **Modèles & Kits / Paramètres / Utilisateurs / Historique / Rapports** : RBAC (`ADMINISTRATEUR`, `OPÉRATEUR`, `CONSULTATION` + rôles personnalisés), journal d'audit complet et 10 rapports exportables en `.xlsx`, `.csv`, `.pdf` et impression.

---

## 2. Démarrage & Variables d'Environnement

Variables requises dans l'environnement d'exécution :
- `SQL_HOST` : Socket Unix Cloud SQL (`/app/cloudsql/<project>:<region>:<instance>`)
- `SQL_USER` / `SQL_PASSWORD` / `SQL_DB_NAME` : Identifiants PostgreSQL applicatifs
- `SQL_ADMIN_USER` / `SQL_ADMIN_PASSWORD` : Identifiants Drizzle Kit (`src/db/drizzle.config.ts`)
- `ADMIN_EMAIL` (optionnel) : E-mail administrateur initial

Commandes :
```bash
npm run dev       # Démarre Express + Vite sur le port 3000
npm run build     # Compile le frontend Vite dans dist/
npm run lint      # Vérifie les types TypeScript (tsc --noEmit)
npx tsx --test tests/businessRules.test.ts  # Exécute les tests métier
```
