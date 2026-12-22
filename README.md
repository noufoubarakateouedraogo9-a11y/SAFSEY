# SAFSEY — Rencontres en Afrique de l’Ouest, en Afrique centrale et en Guinée

Application Next.js App Router, React et TypeScript. **L’authentification et l’abonnement passent par Supabase.** Les profils, conversations, amitiés, partages et justificatifs sont enregistrés dans le navigateur (localStorage + IndexedDB) ; **chaque compte dispose aussi d’un profil public Supabase (`public.profiles`) créé automatiquement à l’inscription**, visible dans la recherche et les pages publiques même sans photo. **Les photos de profil et les publications sont compressées dans le navigateur puis envoyées par défaut sur Vercel Blob (accès public)** dès que `BLOB_READ_WRITE_TOKEN` est défini, avec repli Supabase Storage, VPS Linux ou IndexedDB. Aucune mention technique de stockage n’est affichée aux membres.

L’inscription demande le **Pays** (liste fermée ci-dessous), puis **Ville** et **Quartier** en saisie libre. Le pays détermine la devise, les tarifs convertis automatiquement et les moyens de paiement proposés. Après validation, un **parcours progressif** aide chaque membre à renseigner ses centres d’intérêt et « Ce que je recherche », puis l’emmène vers Découvrir.

## Pays, devises et conversion automatique

Le catalogue vit dans `src/lib/countries.ts` :

- **UEMOA — FCFA (XOF)** : Bénin, Burkina Faso, Côte d’Ivoire, Guinée-Bissau, Mali, Niger, Sénégal, Togo.
- **CEMAC — FCFA (XAF)** : Cameroun, Gabon, Guinée équatoriale, République centrafricaine, République du Congo, Tchad.
- **Guinée — GNF** : Guinée (Orange Money et Mobile Money local, montants affichés en GNF).

Les tarifs de base sont exprimés en XOF (350 / 500 / 700 / 1 000 FCFA par mois). La table `EXCHANGE_RATES` (et la constante `GNF_PER_XOF`) est **configurable dans le code** : XOF et XAF sont à parité (1), la Guinée utilise un taux indicatif **1 XOF = 14,5 GNF** avec arrondi supérieur au multiple de 500 GNF. Il suffit de modifier `GNF_PER_XOF` pour répercuter un nouveau cours sur les tarifs affichés, les montants attendus dans les captures et les revenus consolidés de l’administration.

| Formule (base XOF) | Homme | Femme | Guinée (GNF, taux 14,5) |
| --- | --- | --- | --- |
| Standard | 500 FCFA | 350 FCFA | 7 500 GNF (H) · 5 500 GNF (F) |
| Premium | 1 000 FCFA | 700 FCFA | 14 500 GNF (H) · 10 500 GNF (F) |

Moyens de paiement affichés selon la zone : **Orange Money, Wave et Mobile Money local** (dépôt manuel pour les autres opérateurs) en UEMOA et CEMAC ; **Orange Money et Mobile Money local** en Guinée. Le montant converti et la devise sont affichés avant le dépôt, puis contrôlés automatiquement sur la capture.

L’application est livrée avec **40 profils de démonstration** (30 femmes, 10 hommes) fictifs, ancrés au Burkina Faso, accompagnés de messages écrits et programmés localement. Leur catalogue vit dans `src/lib/seed/profiles.ts` et leurs portraits dans `public/profiles/`.

## Formules et fonctions

| | Standard | Premium |
| --- | --- | --- |
| Tarif mensuel de base (XOF) | **500 FCFA** homme · **350 FCFA** femme | **1 000 FCFA** homme · **700 FCFA** femme (soit +500 / +350) — converti en XAF (parité) ou en GNF selon le pays |
| Liker, écrire, demander en ami, partager un profil, publier | Oui | Oui |
| Badge bleu officiel (profil, Découvrir, messages) | — | Oui |
| Messages éphémères (24 h, 48 h, 72 h, jusqu’à 90 jours) | — | Oui, avec durée active et suppression automatique |
| Visiteurs du profil, j’aime reçus et qui a liké profil/photos, partages | — | Oui |
| Boost de profil (mis en avant 24 h) | — | Oui |
| Messages prioritaires, accusés de lecture « Vu » | — | Oui |
| Brise-glaces rapides, mode discret (masquer le statut en ligne) | — | Oui |
| Voir ce que recherchent les autres membres (Relation sérieuse, Mariage, Pour une nuit, Amitié) | — (renseigner sa propre intention : oui) | Oui |
| Recherche par nom et filtre par âge exact dans Découvrir | Oui | Oui |

- **Essai découverte** : après l’inscription, l’utilisateur dispose d’une journée découverte pour **parcourir librement les profils** (y compris les 40 profils avant toute connexion) et terminer le parcours post-inscription. Aucun modal d’abonnement ne s’ouvre automatiquement à la connexion, à la fin de l’essai ou à la fin du parcours.
- **Ce que je recherche** : chaque membre (essai, Standard ou Premium) enregistre son intention sur son profil (« Relation sérieuse », « Mariage », « Pour une nuit », « Amitié »). Seuls les **membres Premium actifs** voient l’intention des autres profils (y compris « Pour une nuit ») ; les membres Standard, en essai et les visiteurs ne la voient jamais. Chacun voit toujours la sienne.
- **Recherche et âge exact** : la barre de recherche de Découvrir retrouve un profil par son nom (accents, casse et espaces ignorés) et le filtre « Âge exact » n’affiche que les profils ayant exactement cet âge. Ces deux outils sont accessibles à tout le monde, visiteurs compris, en complément des préférences enregistrées.
- **Abonnement obligatoire avant d’agir** : toute action réservée (liker, écrire, ajouter en ami, partager, publier, booster, messages éphémères, mode discret…) ouvre automatiquement le modal d’abonnement. Un visiteur non inscrit ouvre d’abord l’inscription ; l’action en attente reprend après connexion ou validation de l’abonnement.
- **Aucun compteur public** de likes ni d’« abonnés » dans l’interface Standard : les statistiques (j’aime reçus, vues, partages, visiteurs, qui a liké) sont réservées à Premium.
- **Amitié** : « Ajouter en ami » → « Demande envoyée » → « Accepter la demande » → **« Vous êtes amis »** (avec la date). L’ami rejoint alors la liste de partage.
- **Partage** : sur les photos, le cœur (like), le message (écrire), l’accès profil et **« Partager »** (à la place de l’ancien X) ouvrent la liste d’amis (style TikTok) pour envoyer le profil dans la messagerie de l’ami, sous forme de carte cliquable.
- **Un mois payé crédite 30 jours + 3 jours offerts** (33 jours), puis l’abonnement passe `expired`. Un renouvellement anticipé ajoute la période à la date de fin en cours. Les preuves (Orange Money, Wave ou Mobile Money local selon le pays) sont envoyées **uniquement sous forme de capture d’écran ou de photo** (aucune saisie de texte ni de référence) ; elles sont analysées automatiquement dès l’envoi dans le navigateur (voir « Vérification automatique des preuves ») avec le **montant converti dans la devise du pays**. Une preuve conforme est validée automatiquement et active immédiatement la formule Standard ou Premium choisie ; une anomalie claire est refusée automatiquement avec son motif ; en cas de doute, la preuve part en vérification manuelle dans **Validation des abonnements** (l’administration peut toujours **Accepter** ou **Refuser** avec un motif affiché au membre). Dépôt au **65 88 28 44** au nom de **Noufou Barakate Ouédraogo**. Aucun prélèvement automatique.

## Vérification automatique des preuves (prioritaire)

L’image envoyée est analysée dans le navigateur (`src/lib/proofCheck.ts`) avant tout contrôle humain :

- **Intégrité** : image lisible, dimensions suffisantes (au moins 240 × 240 px).
- **Nom du bénéficiaire** : « Noufou Barakate Ouédraogo » (casse, accents et ordre des mots tolérés).
- **Numéro de dépôt** : `65 88 28 44`, les chiffres devant apparaître sur le message de paiement.
- **Montant converti** : il doit correspondre exactement au tarif de la formule choisie dans la devise du pays (350 / 500 / 700 / 1 000 FCFA en XOF/XAF ; 5 500 / 7 500 / 10 500 / 14 500 GNF en Guinée, selon le genre et la formule). Les séparateurs de milliers lus par l’OCR (espaces, points, virgules) sont tolérés.
- **Devise** : la devise attendue selon le pays doit être lisible (`FCFA`/`XOF`/`XAF` ou `GNF`). Une devise différente clairement lisible (ex. FCFA sur un compte guinéen) entraîne un refus automatique ; une devise illisible laisse la preuve en vérification manuelle.
- **Date et heure** : elles doivent être visibles ; la preuve doit dater de **moins de 30 minutes** (une date future est refusée). Une preuve expirée est refusée automatiquement.
- **Référence de transaction** : elle doit être lisible et n’avoir **jamais servi** sur l’appareil (hors preuves refusées). Une référence déjà utilisée entraîne un refus automatique, même si tout le reste est conforme.
- **Anti-doublon de capture (hash)** : chaque capture reçoit une empreinte stable (`src/lib/captureHash.ts`) enregistrée avec la preuve ; renvoyer la même image, même avec une autre référence, est refusé automatiquement. La référence et l’empreinte sont contrôlées sur tous les comptes de l’appareil.
- **Cohérence de l’analyse** : le montant et la devise analysés sont comparés au tarif et à la devise du pays du membre ; toute incohérence est refusée automatiquement.
- **Absence de retouche** : heuristique d’erreur de recompression (ELA) sur blocs pour repérer des zones visiblement modifiées.

Décision : **acceptée automatiquement** uniquement si *tous* les contrôles sont explicitement réussis et sans anomalie visuelle ; **refusée automatiquement** dès qu’un contrôle échoue, que la devise ou le montant est incohérent, ou que la référence / l’empreinte de capture a déjà été utilisée ; sinon **en attente de vérification manuelle** (OCR indisponible ou peu fiable, devise illisible, anomalie visuelle suspectée, analyse incomplète). L’OCR (Tesseract.js) est chargé à la demande depuis le CDN jsDelivr ; sans réseau, la preuve reste en attente et l’administration peut la traiter manuellement. La décision finale de l’administrateur reste toujours possible et prioritaire sur l’analyse automatique.

## Architecture

| Sujet | Emplacement | Portée |
| --- | --- | --- |
| Identité, e-mail, mot de passe | Supabase Auth (`src/lib/supabase/*`, `/auth/callback`, `/auth/finish`, `src/proxy.ts`) | Compte Supabase |
| Statut et formule d’abonnement | Table Supabase `public.subscriptions` (`status`, `tier`), clé `auth.uid()` | Compte Supabase |
| Profil, recherche et pages publiques | Table Supabase `public.profiles` (créée par trigger `handle_new_user`, **source de vérité** du profil membre ; champs privés lus via la RPC `get_my_profile()`), `public.profile_photos`, RLS `SELECT` public | Tous les comptes / propriétaire pour les champs privés |
| Miroir local du profil (nom, âge, quartier, bio, avatar, centres d’intérêt, préférences) | `localStorage`, clé `noir.local.v4.<user_id>`, hydraté depuis `public.profiles` à chaque session | Appareil |
| Photos, stories, vocaux, preuves de paiement (métadonnées) | `localStorage` + IndexedDB (`noir_photos_v1`) | Appareil |
| Photos de profil, photos et stories (fichiers) | **Vercel Blob** (`access: 'public'`) par défaut, puis Supabase Storage (`safsey-photos`), VPS, sinon IndexedDB | Distant ou appareil |
| Profils de démonstration et conversations | `src/lib/seed/*` + `localStorage` de l’appareil | Bundle + appareil |
| Client de données local | `src/lib/client.ts` (dispatch local avec repli hors stockage) | Navigateur |
| Configuration du stockage | `src/lib/storage.ts` + route serveur `src/app/api/storage/route.ts` | Serveur / navigateur |

Conséquences assumées :

- Les profils de démonstration sont embarqués dans l’application : ils sont identiques sur chaque appareil, mais chaque membre a ses propres conversations, amitiés, partages, sa propre rotation et ses propres horaires, stockés localement.
- Effacer les données du site supprime le profil local, les photos locales, les stories, les conversations et les justificatifs. Les photos déjà envoyées dans Supabase Storage ou sur le VPS sont supprimées au mieux lors des suppressions dans l’application ; le compte Supabase et l’abonnement restent inchangés.
- Routes serveur : `/api/blob/upload` (envoi vers Vercel Blob + ligne `profile_photos`), `/api/storage` (envoi/suppression relayés vers le VPS, vérification du jeton Supabase) et `/api/admin/login`, `/api/admin/logout`, `/api/admin/session` (authentification de l’espace privé). Le retour de confirmation d’e-mail / réinitialisation utilise `/auth/callback` ; `src/proxy.ts` (convention Next 16, remplace `middleware.ts`) rafraîchit la session Supabase à chaque navigation et rechargement.

## Configuration Supabase

1. Créer un projet sur [supabase.com](https://supabase.com).
2. Dans **SQL Editor**, exécuter `supabase/schema.sql` (ré-exécutable). Il crée :
   - `public.subscriptions` (colonnes `status`, `plan`, **`tier`** `standard|premium`, RLS par utilisateur) ;
   - **`public.profiles`** : une ligne par compte, créée automatiquement par le trigger `auth.users → public.handle_new_user()` dès l’inscription, sans attendre la première connexion. Colonnes : `id` (UUID `auth.users`, clé primaire), `email` (jamais exposé), `name`, `username`, `avatar_url`, `bio`, `age`, `gender`, `country`, `city`, `quartier`, **`interests`** (jsonb, lisible publiquement), `created_at`, `updated_at`, et les champs privés **`looking_for`**, **`onboarding_completed`**, **`discovery`**. **RLS `SELECT`** : profils publics lisibles (`anon`, `authenticated`), ligne du membre connecté (`auth.uid() = id`) ; insertion/mise à jour limitées à `auth.uid() = id`. Privilèges par colonne : l’**e-mail** et les **champs privés** ne sont jamais accordés en `SELECT` direct ; la RPC `public.get_my_profile()` (`SECURITY DEFINER`, filtrée sur `auth.uid()`, exécutable par `authenticated` uniquement) renvoie la fiche complète du compte connecté. La migration ajoute les nouvelles colonnes sans perte et marque `onboarding_completed = true` pour les profils déjà complets ;
   - **`public.profile_photos`** : publications `photo` / `story` / `avatar` avec URL `https` publique (Vercel Blob, Supabase Storage ou VPS), **RLS `SELECT` public**, insertion et suppression limitées à ses propres photos ;
   - le rattrapage des comptes déjà inscrits (`insert … from auth.users on conflict do nothing`) ;
   - le bucket public **`safsey-photos`** et ses politiques Storage (repli si Vercel Blob n’est pas configuré).

   > Si une ancienne table `subscriptions` existe sans colonne `tier`, le script ajoute la colonne (`alter table … add column if not exists tier`). Un nouveau compte reçoit **1 jour d’essai découverte en consultation seule**, puis passe en **paiement requis**. Sans table ni variables Supabase, ce jour est calculé localement à partir de la date d’inscription, les interactions restent verrouillées et l’application demeure consultable.
3. Dans **Authentication → Providers**, activer **Email** (connexion et inscription par adresse e-mail et mot de passe uniquement).
4. **Redirect URLs — Supabase → Authentication → URL Configuration** (Site URL et Redirect URLs, remplacer `safsey.vercel.app` par votre domaine réel) :
   - Site URL : `https://safsey.vercel.app`
   - `https://safsey.vercel.app/auth/callback`
   - `http://localhost:3000/auth/callback`
   - `https://*-<votre-team>.vercel.app/auth/callback` (optionnel : previews Vercel)
   - Le code calcule `redirectTo` dynamiquement depuis `window.location.origin` (`/auth/callback?next=…`) : chaque origine réellement utilisée (domaine Vercel, domaine personnalisé, localhost) doit figurer dans cette liste, sinon Supabase renvoie une erreur de redirect non autorisé.
5. Renseigner les variables dans Vercel (ou `.env.local` en développement) :

```bash
NEXT_PUBLIC_SUPABASE_URL=https://<PROJECT_REF>.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=<clé anon ou publishable>
BLOB_READ_WRITE_TOKEN=<jeton du store Vercel Blob>
```

La clé `anon`/publishable est publique par conception. Ne jamais exposer la clé `service_role` sous un préfixe `NEXT_PUBLIC_`. `.env.example` sert de modèle ; **aucune variable n’est requise pour compiler**. Les alias `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` et `NEXT_PUBLIC_SUPABASE_PROJECT_URL` sont acceptés automatiquement.

## Espace administrateur privé `/admin`

Aucun bouton, point, lien ou raccourci vers l’administration n’est présent dans l’interface publique. L’accès se fait uniquement en saisissant l’URL `/admin`, protégée **côté serveur** :

- `ADMIN_PASSWORD` (obligatoire, 8 caractères minimum) est vérifié uniquement par la route serveur `/api/admin/login` ; aucun mot de passe ni code PIN n’est présent dans le bundle client.
- `ADMIN_SESSION_SECRET` (facultatif) signe le cookie de session `safsey_admin` (HMAC SHA-256, `httpOnly`, `sameSite=lax`, 8 heures). À défaut, le mot de passe administrateur sert de clé de signature.
- Les tentatives sont limitées (8 essais par fenêtre de 10 minutes et par adresse). La page `/admin` et la route `/api/admin/session` refusent toute session absente, expirée ou falsifiée.
- Sans `ADMIN_PASSWORD`, la page affiche seulement que l’espace n’est pas configuré ; le build et le reste de l’application fonctionnent normalement.

L’espace couvre : tableau de bord (profils, abonnés, Premium, essais, verrouillés, expirés, revenus, preuves en attente, signalements ouverts, inscriptions parrainées, activité récente), **Validation des abonnements** (capture, utilisateur, offre et montant, contrôles automatiques détaillés, décision automatique ou manuelle ; **Accepter** active immédiatement la formule même après un refus automatique, **Refuser** avec motif), **Parrainage** (génération de liens nominatifs uniques, lien copiable, compteurs d’entrées et d’inscriptions, liste des filleuls, suppression), gestion des utilisateurs (recherche par nom, e-mail, ville, quartier ou pays, édition nom/âge/pays/ville/quartier, suppression, bannissement, restriction temporaire ou définitive, abonnement offert avec durée ou illimité, badge bleu forcé/retiré, réinitialisation) ; chaque preuve affiche le pays, la devise et le montant d’origine, et les revenus sont consolidés en FCFA (XOF) via la table de conversion, modération du contenu (masquer/supprimer photos et stories), signalements (traiter, ignorer, masquer le profil visé), profils de démonstration (masquer/afficher, booster) et annonces officielles. Les données applicatives étant locales à l’appareil, l’administration agrège les comptes présents dans ce navigateur ; les preuves et médias associés y sont également stockés. L’admin se rafraîchit en direct (toutes les 4 secondes, aux événements de stockage et au retour de focus).

## Parrainage nominatif

- Depuis **Admin → Parrainage**, l’administrateur saisit le nom d’une personne et génère un lien unique `/i/<CODE>` (code dérivé du nom + suffixe aléatoire, doublons de nom refusés en ignorant casse, accents et espaces).
- Chaque ouverture du lien est comptée comme une **entrée** (une fois par session de navigation) et visible en direct dans l’admin.
- Lorsqu’un visiteur arrive par un lien de parrainage puis crée son compte sur l’appareil, l’**inscription est attribuée au parrain** (nom et e-mail du filleul, date). Le lien n’est consommé qu’une seule fois, pour une seule inscription.
- Les membres disposent aussi de leur propre lien d’invitation `/i/<code personnel>` (profil → « Copier mon lien d’invitation ») avec compteur de clics.
- Le suivi est stocké localement sur l’appareil (`safsey.referrals.v1`, `safsey.referral.pending.v1`, `safsey.invite.clicks.v1`), conformément à l’architecture local-first.

## Stockage des photos et des vocaux : Vercel Blob par défaut, repli Supabase / VPS / local

Le choix est calculé côté serveur par `/api/storage`, puis appliqué par `src/lib/storage.ts` :

| Ordre | Fournisseur | Condition | Envoi |
| --- | --- | --- | --- |
| 1 | **Vercel Blob** | `BLOB_READ_WRITE_TOKEN` présent (ou `STORAGE_PROVIDER=blob`) | Photo de profil (360 px), photo ou story **compressée dans le navigateur** (JPEG, max 1200 px, qualité 0,82) puis envoyée en multipart à `/api/blob/upload` ; le serveur vérifie le jeton Supabase du membre et écrit dans le store avec `put(…, { access: 'public' })` (chemin `profiles/<user_id>/<uuid>.<ext>`). L’URL publique `https://…public.blob.vercel-storage.com/…` est enregistrée dans Supabase : `profiles.avatar_url` pour l’avatar, `profile_photos` (`kind = photo｜story｜avatar`) pour les publications. Suppression de ses propres fichiers via `DELETE /api/blob/upload?url=…` (contrôle du préfixe `profiles/<user_id>/`). Store public, 1 Go de trafic inclus. |
| 2 | **VPS** | `STORAGE_PROVIDER=vps` ou `auto` avec `VPS_STORAGE_URL` + `VPS_STORAGE_SECRET` | Le navigateur poste vers `/api/storage` qui relaie en `PUT` vers `VPS_STORAGE_URL/<user_id>/<uuid>.<ext>` avec le jeton Bearer ; l’URL publique vient de `VPS_STORAGE_PUBLIC_URL` (ou `VPS_STORAGE_URL`). Photos et URL publiques miroités dans `profile_photos`. La suppression relaie un `DELETE`. |
| 3 | **Supabase Storage** | `NEXT_PUBLIC_SUPABASE_URL` + clé publique présents | Envoi direct du navigateur dans le bucket `SUPABASE_STORAGE_BUCKET` / `NEXT_PUBLIC_STORAGE_BUCKET` (défaut `safsey-photos`), chemin `<user_id>/<uuid>.<ext>`, puis URL publique miroitée dans `profile_photos`. Photos (JPEG, PNG, WebP) et vocaux (WebM, OGG, MP3, M4A) jusqu’à 8 Mo. |
| 4 | **Local (repli)** | Aucune configuration ou fournisseur indisponible | IndexedDB sur l’appareil (`noir_photos_v1`), comme auparavant. |

Variables (voir `.env.example`) : `BLOB_READ_WRITE_TOKEN` (ajouté par l’intégration Vercel Blob ou à coller), `STORAGE_PROVIDER` (`auto`, `blob`, `supabase`, `vps`, `local`), `SUPABASE_STORAGE_BUCKET`, `NEXT_PUBLIC_STORAGE_BUCKET`, `VPS_STORAGE_URL`, `VPS_STORAGE_SECRET`, `VPS_STORAGE_PUBLIC_URL`. Les variables VPS et le jeton Blob restent côté serveur. La route `/api/blob/upload` exige un jeton de session Supabase valide (en-tête `Authorization: Bearer <access_token>`) et limite l’envoi à 6 Mo compressés (JPEG/PNG/WebP). Sans variables, le build fonctionne et les photos comme les vocaux restent locaux (IndexedDB). L’interface reste neutre : aucun bandeau ni texte n’indique où les photos, vocaux ou réglages sont stockés. Les messages vocaux restent locaux lorsque les photos partent sur Vercel Blob.

## Fonctionnement

### Comptes et abonnement

- Inscription / connexion par e-mail et mot de passe via `supabase.auth.signUp` et `signInWithPassword`. À l’inscription, le **Pays** se choisit dans le catalogue (UEMOA/XOF, CEMAC/XAF, Guinée/GNF) ; **Ville** et **Quartier** restent en texte libre. Le pays est enregistré dans les métadonnées Supabase (`country`, code ISO) et dans le profil local ; il reste modifiable depuis Profil → Modifier.
- **Séparation stricte connexion / inscription** : `signUp` seul crée le compte et la fiche profil (le trigger SQL, ou `syncPublicProfile(…, { create: true })` si le trigger n’a pas tourné) ; `signInWithPassword` ne fait que relire le compte et le profil existants (`get_my_profile()` / `profiles` par `user.id`) et ne crée jamais de compte ni de ligne profil. Les mêmes données, centres d’intérêt et préférences sont retrouvés sur tout appareil.
- **Fermeture immédiate et vérification du profil** : dès que l’authentification réussit, la modale se ferme sans message d’attente bloquant ; un court écran de chargement couvre la vérification de la fiche Supabase, puis l’accueil s’affiche directement si le profil est complet. L’onboarding (centres d’intérêt, intention, présentation) n’est proposé que si le parcours n’est pas terminé (`onboarding_completed = true` fait foi ; repli sur les informations obligatoires pour une ancienne base). Une action réservée demandée avant la connexion reprend après le parcours. En cas de panne de lecture, un écran « Connexion interrompue » avec « Réessayer » remplace l’onboarding par défaut ; un miroir local du même compte sert de repli hors ligne.
- **Persistance mobile** : la session Supabase (cookies PKCE rafraîchis par `src/proxy.ts`, `onAuthStateChange`) est réconciliée au retour d’onglet, au focus, à la reconnexion réseau et au changement de stockage ; le miroir local du compte est re-hydraté depuis Supabase à chaque vérification. Un ancien état local ou un cache de ressources périmé est remplacé dès que le compte change.
- **Confirmation d’e-mail et mot de passe oublié** : les liens reçus passent par `/auth/callback` (`exchangeCodeForSession` / `verifyOtp` côté serveur) puis `/auth/finish`, qui vérifie l’utilisateur, complète les informations manquantes si nécessaire et ouvre la page demandée. Les erreurs (lien expiré, e-mail non confirmé, panne réseau) sont traduites en français par `src/lib/authMessages.ts` : identifiants incorrects, e-mail non confirmé, compte déjà existant, mot de passe trop faible, trop de tentatives, e-mail invalide, inscription fermée, lien expiré, panne réseau, redirect non autorisé. `src/proxy.ts` rafraîchit la session (cookies PKCE) à chaque navigation et rechargement pour que le membre reste connecté en production Vercel.
- **Fiche Supabase source de vérité** : `loadSession` lit `public.profiles` (`fetchOwnProfile` : RPC `get_my_profile()`, repli `SELECT` par `id`) puis hydrate le miroir local (`hydrateMemberFromProfile`) — données du profil, centres d’intérêt, intention et préférences de découverte (`discovery`) — sans jamais écrire lors d’une connexion. Les écritures ont lieu à l’inscription et à la complétion explicite du parcours (`syncPublicProfile`, `pushDiscoveryPrefs`). Le trigger SQL crée la ligne dès l’inscription, même avant la première visite et sans photo. Un membre sans photo reçoit un **avatar par défaut** (initiale sur fond neutre) et reste visible dans la recherche publique et le fil.
- **Recherche et visibilité publiques** : `Découvrir` fusionne les publications locales, **tous les comptes publics Supabase** (les plus récents d’abord ; photos publiées dans `profile_photos` ou carte « profil » avec avatar par défaut s’il n’y en a pas) puis les 40 profils du catalogue. La recherche par nom (insensible aux accents, à la casse et aux espaces) et le filtre « Âge exact » s’appliquent à tous ces profils, visiteurs compris. Aucune carte sans image valide n’est affichée. La page `/profile/<uuid>` présente le profil public (avatar, bio, ville/quartier, galerie) à tous ; les actions sur un profil public distant ouvrent sa page.
- **Parcours post-inscription** : affiché aux nouveaux comptes et aux fiches dont `onboarding_completed` n’est pas vrai (jamais par défaut pendant la vérification de session), quel que soit le statut d’abonnement. Trois étapes fluides sur mobile : (1) centres d’intérêt et activités à choix multiple avec ajout libre (Cuisine, Voyage, Commerçant, Entrepreneur…), (2) « Ce que je recherche » obligatoire (Relation sérieuse, Mariage, Pour une nuit, Amitié), (3) présentation facultative avec récapitulatif. L’ensemble est enregistré sur le profil via `PATCH /api/profile`, puis poussé vers Supabase (`syncPublicProfile(…, { create: true })`, `pushDiscoveryPrefs`) avant de rediriger vers Découvrir sans ouvrir l’abonnement. Les comptes existants complets ne revoient pas ce parcours ; tout est modifiable depuis Profil → Modifier.
- Mot de passe oublié : lien Supabase vers `/auth/reset-password`.
- Aucun message d’erreur Supabase brut sur Connexion / Inscription : si la configuration locale manque, cliquer sur « Continuer » affiche une erreur neutre.
- **Essai découverte puis abonnement** : un nouveau compte est `trial` pendant 24 heures. Pendant l’essai, l’utilisateur parcourt les profils, consulte les fiches et stories ; toute action réservée ouvre l’abonnement Standard / Premium. Une fois `active`, toutes les fonctions de la formule sont disponibles. À l’échéance, le statut passe `expired` : consultation seule, aucun modal automatique.
- Choix de la formule dans le modal d’abonnement ou la page `/subscribe` : cartes Standard et Premium avec tarifs convertis selon le pays et le genre, liste des fonctions, pays/devise affichés, moyens de paiement de la zone (Orange Money, Wave, Mobile Money local — Orange Money et Mobile Money local en Guinée), bénéficiaire et numéro de dépôt copiable puis **envoi d’une capture / photo uniquement** (aucune saisie de texte). L’image est analysée automatiquement dès son envoi avec le montant converti et la devise du pays ; le résultat détaillé (nom du bénéficiaire, numéro, montant, devise, date/heure de moins de 30 min, référence unique, capture unique, absence de retouche) s’affiche ; l’historique des preuves indique **En attente de validation**, **Validé** ou **Refusé** avec le motif éventuel. Une preuve validée automatiquement ou acceptée par l’administration active immédiatement la formule et la durée payée.

### Profils de démonstration, amitié et messagerie

- 40 profils fictifs : 30 femmes (`f01`…`f30`, ids `-101`…`-130`) et 10 hommes (`m01`…`m10`, ids `-201`…`-210`), prénoms et villes burkinabè, métiers et centres d’intérêt variés. Les bios et les messages sont en français naturel, sans formule robotique. Une partie des profils sont Premium (badge bleu) et quelques-uns sont mis en avant.
- **Découverte ouverte** : « Découvrir » affiche immédiatement les 40 profils avec leurs photos, même sans compte (les profils Premium mis en avant en tête). La barre de recherche par nom et le filtre « Âge exact » sont visibles et utilisables par tous, visiteurs compris ; ils se combinent avec les préférences de découverte (genre, âge min./max., lieu) et le défilement des cartes reste fluide (hauteur de carte recalculée à froid, clavier mobile et rotation gérés). Un visiteur peut consulter les fiches ; liker, écrire, partager ou ajouter en ami ouvre l’inscription puis l’abonnement.
- **Intentions et centres d’intérêt** : chaque profil du catalogue porte des centres d’intérêt et une intention, distribuée de façon cyclique et incluant « Pour une nuit ». Côté données, `lookingFor` n’est envoyé au client que pour le membre lui-même ou pour un viewer Premium actif (`toSeedPerson(seed, revealLookingFor)`, `feed()`, `getProfile()`), jamais pour un visiteur, un compte en essai ou Standard.
- **Ciblage strict** : un profil féminin n’écrit qu’aux membres masculins, un profil masculin n’écrit qu’aux membres féminins. Toute interaction avec un profil du même genre est refusée. Après inscription, un membre ne voit que son propre contenu et les profils du genre opposé.
- **Rotation équitable** : à chaque inscription, **1 ou 2 profils du genre opposé** sont mobilisés (2 au maximum), en privilégiant ceux qui n’ont pas servi depuis 21 jours. Les autres restent en réserve pour les inscriptions suivantes. La carte de rotation est locale à l’appareil (`noir.rotation.v1`).
- **Horaires** : le premier message automatique part **60 minutes après l’inscription** (date de création du compte Supabase). Chaque message envoyé par le membre — y compris lorsqu’il écrit en premier à un profil — déclenche une réponse **30 minutes plus tard**, jamais avant. Les échéances sont persistées : fermer l’onglet ne les annule pas, et les messages en retard partent au retour.
- Le moteur (`src/lib/engine.ts`) vérifie les échéances (messages, acceptation d’amitié, accusés de lecture, purge des éphémères) toutes les 15 secondes lorsque l’application est ouverte, au retour de veille et au chargement.
- **Accusés de lecture** : un message envoyé est marqué « Vu » après 2 minutes (affiché aux membres Premium avec l’échéance des éphémères et le badge « Prioritaire » pour les messages Premium).
- **Messages éphémères** (Premium) : durée réglable par conversation parmi 24 h, 48 h, 72 h, 7 jours, 30 jours et 90 jours (0 = désactivés). La durée active est affichée, chaque nouveau message porte une échéance (« Disparaît dans … ») et il est supprimé automatiquement à expiration.
- **Messages vocaux** : en plus du texte, chaque discussion permet d’enregistrer un vocal de **2 minutes maximum (120 s)** avec chronomètre visible et arrêt automatique à 02:00. L’enregistrement peut être écouté avant envoi, recommencé ou supprimé ; une fois envoyé, il se lit directement dans la conversation. Aucun appel vocal ou vidéo n’existe dans l’application. L’envoi d’un texte comme d’un vocal exige un abonnement actif (ou une activation offerte par l’administration).
- **Signalement et blocage** : chaque profil et chaque discussion propose « Signaler » avec les motifs **Signaler un code / tentative d’arnaque**, **Faux profil / usurpation**, **Comportement inapproprié**, **Spam / harcèlement**, **Autre** (+ précision) et une confirmation visuelle après envoi. « Bloquer » masque immédiatement le profil, la discussion, les mentions J’aime et l’amitié, et empêche tout nouveau contact ; la liste des utilisateurs bloqués est gérée dans **Paramètres → Utilisateurs bloqués**.
- Une réponse rebondit sur le message reçu (travail, ville, cuisine, musique, week-end…), pose au plus une question et évite de répéter les questions déjà posées. Les brise-glaces rapides (Premium) pré-remplissent le champ de message.

### Mode test (délais accélérés)

Pour vérifier facilement les messages programmés :

- ouvrir `/?test=fast` : l’horloge des conversations est accélérée **120 ×** (premier message après ~30 secondes, réponse après ~15 secondes, « Vu » après ~1 seconde) ;
- ouvrir `/?test=normal` : retour aux délais réels (60 min / 30 min).

Le réglage est mémorisé dans `localStorage` (`noir.test.speed`) et ne modifie ni les textes ni les règles d’accès. À réserver aux tests : en production, ne pas communiquer ce paramètre.

### Publications et photos

- Publication : compression dans le navigateur (`fileToDataUrl` : max 1200 px, JPEG qualité 0,82 ; avatar 360 px) puis envoi vers **Vercel Blob** (`POST /api/blob/upload`, accès public) qui enregistre l’URL publique dans Supabase (`profile_photos`, et `profiles.avatar_url` pour la photo de profil). Avec Supabase Storage ou VPS, le fichier est envoyé au stockage distant et l’URL publique est miroitée dans `profile_photos` ; si la session a expiré pour l’avatar, repli sur l’image locale ; sans stockage distant, repli sur IndexedDB (original + aperçu). La publication apparaît immédiatement dans Découvrir et sur le profil.
- Suppression : les clés IndexedDB ne sont effacées que lorsqu’aucune publication ne les utilise plus ; le fichier distant est supprimé au mieux (Vercel Blob `del`, Supabase `remove` ou `DELETE /api/storage`).
- Fluidité : le fil Découvrir et les galeries utilisent un défilement virtualisé (seules les cartes voisines sont rendues), des écouteurs de scroll throttlés par `requestAnimationFrame` et un verrou de molette ; le swipe horizontal des photos et vertical des profils reste fluide sur mobile. La carte courante et la photo consultée sont mémorisées pendant la session : ouvrir un profil puis revenir avec Retour restaure la position exacte sans remonter le fil. Un double clic ou double tap sur Découvrir (hors boutons, champs et stories) actualise le fil, remonte en haut et fait tourner l’ordre des profils pour montrer de nouvelles photos.

## Photos des 40 profils

Les fichiers sont installés dans :

- `public/profiles/f01.jpg` … `f30.jpg` pour les femmes ;
- `public/profiles/m01.jpg` … `m10.jpg` pour les hommes.

Chaque portrait a été attribué à un profil du même genre et d’âge apparent cohérent (écart maximal de deux ans avec l’âge indiqué). Les visuels fournis sont des **portraits fictifs** destinés à l’application : ils ne représentent pas des personnes réelles et ne doivent pas être présentés comme tels. `photos-source/README.txt` conserve la correspondance entre chaque fichier et son profil. Les portraits sont recadrés en **720 × 960**.

Pour remplacer tout ou partie des photos :

1. créer `photos-source/femmes/` et `photos-source/hommes/` ;
2. y déposer les photos aux formats JPEG, PNG, WebP ou AVIF (portrait vertical recommandé) ;
3. lancer :

```bash
npm run photos
# ou, depuis un autre dossier :
npm run photos -- --from="C:/Users/moi/Photos"
```

Le script `scripts/import-photos.mjs` recadre chaque image en **720 × 960**, applique une rotation EXIF correcte, compresse en JPEG qualité 88 et l’écrit sous le bon nom (`f01.jpg`…, `m01.jpg`…). Les fichiers sont pris dans l’ordre alphabétique du dossier : renommer au besoin (`awa.jpg`, `mariam.jpg`, …). Les visuels non remplacés conservent leur portrait actuel.

Aucune photo de démonstration n’est envoyée sur le réseau : tout est servi depuis `public/profiles/`.

## Lancer

```bash
npm install
npm run dev
```

HTTPS (ou localhost) est requis pour Supabase PKCE, IndexedDB et la PWA. Un fichier `.env.local` est fourni avec `ADMIN_PASSWORD` et `ADMIN_SESSION_SECRET` pour que `/admin` fonctionne immédiatement en local (voir « Espace administrateur privé »).

## Déploiement

1. **Vercel (recommandé)** : importer le dossier `dating-app` (ou pousser le dépôt sur GitHub/GitLab puis l’importer). Framework détecté : Next.js ; commande de build `npm run build`, dossier de sortie `.next`. Aucune variable n’est obligatoire pour compiler.
2. **Variables d’environnement à définir dans Vercel → Settings → Environment Variables** :
   - `ADMIN_PASSWORD` (obligatoire pour activer `/admin`, 8 caractères minimum) et de préférence `ADMIN_SESSION_SECRET` (chaîne aléatoire longue) ;
   - `NEXT_PUBLIC_SUPABASE_URL` et `NEXT_PUBLIC_SUPABASE_ANON_KEY` pour activer les comptes réels, l’abonnement Supabase et les profils publics ;
   - `BLOB_READ_WRITE_TOKEN` (Vercel → Storage → Blob, store public) pour les photos de profil et publications sur Vercel Blob ;
   - facultatif : `STORAGE_PROVIDER`, `SUPABASE_STORAGE_BUCKET`, `VPS_STORAGE_URL`, `VPS_STORAGE_SECRET`, `VPS_STORAGE_PUBLIC_URL` (voir `.env.example`).
3. **Supabase** : exécuter `supabase/schema.sql` (tables `profiles`, `profile_photos`, trigger, RLS, RPC `get_my_profile()`, bucket) et déclarer les Redirect URLs (`https://<domaine>/auth/callback`, `http://localhost:3000/auth/callback`) dans Authentication → URL Configuration.
4. **Vérification après déploiement** : ouvrir `/` (comptes publics + 40 profils visibles), se connecter avec e-mail/mot de passe puis **recharger** la page (la session doit rester active), publier une photo et vérifier l’URL publique Vercel Blob dans `profile_photos`, vérifier la présence du compte dans la recherche publique même sans photo (avatar par défaut), `/subscribe` (envoi d’une capture), `/admin` (connexion avec `ADMIN_PASSWORD`, onglets Validations et Parrainage), créer un lien de parrainage et ouvrir `/i/<CODE>` dans un autre navigateur.
5. **Sécurité** : ne jamais exposer `ADMIN_PASSWORD`, `ADMIN_SESSION_SECRET` ou une clé `service_role` dans le dépôt ou une variable `NEXT_PUBLIC_*`. Après le déploiement, remplacer le mot de passe fourni dans `.env.local`. `.env.local` est ignoré par Git (`.gitignore`).

## Vérifier

```bash
npm run typecheck
npm run lint -- --max-warnings=0
npm test
npm run build
```

Tester ensuite avec de vrais identifiants : inscription e-mail avec choix du Pays (vérifier Burkina Faso en FCFA/XOF, Cameroun en FCFA/XAF et Guinée en GNF avec Orange Money), Ville et Quartier libres, confirmation, connexion (fermeture immédiate de la modale, accueil direct si profil complet, centres d’intérêt seulement si fiche incomplète), réinitialisation, parcours post-inscription (intérêts, intention, présentation) puis arrivée sur Découvrir, vérification des tarifs convertis en GNF (5 500 / 7 500 / 10 500 / 14 500 GNF) et du refus d’une capture déjà envoyée ou d’un montant/devise incohérent, consultation des 40 profils avant et après inscription, recherche par nom et filtre par âge exact, absence de modal automatique à la connexion, ouverture de l’abonnement sur une action réservée, envoi d’une capture de paiement (validation ou refus automatique, sinon traitement manuel dans `/admin` où l’acceptation active la bonne formule), génération d’un lien de parrainage nominatif dans `/admin` → Parrainage puis ouverture de `/i/<CODE>` et inscription pour vérifier les compteurs en direct, enregistrement d’un vocal de 2 minutes maximum avec écoute et suppression avant envoi, envoi d’un message texte et vocal, signalement puis blocage d’un profil et déblocage depuis Paramètres, visibilité de « Ce que je recherche » réservée aux Premium actifs, premier message programmé (60 min), réponse après un message envoyé (30 min), amitié et partage vers un ami, messages éphémères et « Vu », boost et mode discret, création d’une photo (Supabase Storage, VPS ou repli automatique) et d’une story, retour depuis un profil avec position et photo conservées, double tap sur Découvrir, puis rechargement pour vérifier la persistance. Vérifier qu’aucune mention de stockage, d’appareil ou de configuration Supabase n’apparaît dans l’interface et qu’aucun lien admin n’est visible.
