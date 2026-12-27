# Stock multipays — procédure de recette et mise en service

## Modèle
- `variants.stock` reste le total disponible (pas le stock physique). La somme des affectations dans `stock_locations` ne doit jamais le dépasser ; le solde est **non affecté**.
- Les articles réservés et inutilisables restent comptabilisés séparément, par pays de préparation. Chaque commande conserve l'emplacement d'origine sur sa ligne. Une annulation ou un retour reçu restitue au même emplacement, même si les routes ont changé.
- Un transfert est une confirmation d'un mouvement physique effectué, non une demande d'expédition. Il ne déplace que le disponible. Le total global reste identique et l'opération est tracée.
- Par défaut, le mode multipays est désactivé : les commandes utilisent les articles non affectés. Quand activé, les ventes utilisent exclusivement le pays de préparation configuré pour la destination (par défaut le pays de destination), sans prélèvement automatique sur un autre pays. Pas de commande répartie entre plusieurs emplacements.
- Les quantités historiques ne sont jamais affectées automatiquement. Les anciens retours et annulations réintègrent le non-affecté. Une nouvelle création de produit ajoute ses quantités au non-affecté ; une diminution via l'édition du produit ne peut effacer des quantités affectées.

## Recette locale
```sh
npm ci
npm test
npm run build
npm install --prefix /tmp/mac-recette-deps --no-save @electric-sql/pglite@0.6.4 @sparticuz/chromium@143.0.4 playwright
RECETTE_DEPS=/tmp/mac-recette-deps node scripts/recette-multipays.mjs
```
Le script exerce PostgreSQL local (PGlite) et la même couche SQL que Vercel ; Chromium ouvre les fichiers de build et appelle l'API locale uniquement. Aucun secret, compte réel ni paiement.

## Recette Supabase hébergée obligatoire avant production
1. Sauvegarder le schéma et les données de production. Ne pas utiliser les données personnelles de production pour la recette.
2. Provisionner un **projet Supabase de recette distinct** (données fictives). Exécuter `supabase/schema.sql` pour un projet neuf, ou `supabase/stock-multipays.sql` pour évoluer depuis un schéma existant. La migration est additive et rejouable.
3. Configurer les variables Supabase de **Preview** Vercel distinctes de **Production** : base, URL, clés d'auth et stockage. Ne pas placer les secrets dans GitHub ou dans le chat.
4. Vérifier configuration, connexions client/gérant, création d'un article fictif, transfert, réservation, avancée de commande, annulation, retour, inventaire, exports et droits d'accès. Tester desktop et mobile. Vérifier l'absence de données fictives en production.
5. Après réussite et accord de mise en ligne : appliquer la migration additive à la production, vérifier l'intégrité des stocks, fusionner la PR et contrôler les routes en lecture. Laisser le mode multipays désactivé tant que le gérant n'a pas compté et affecté les quantités physiques réelles. Activer ensuite dans **Stock > Stock par pays** avec les routes vérifiées.
6. En cas d'incident, suspendre les commandes (réglages), désactiver le mode multipays seulement si les quantités non affectées sont effectivement vendables. Éviter de supprimer les tables ou de rejouer des mouvements.
