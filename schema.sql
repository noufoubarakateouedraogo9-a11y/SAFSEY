-- ===========================================================================
-- SAFSEY — Schéma Supabase complet
--   À exécuter dans Supabase → SQL Editor (une seule fois, ré-exécutable).
--
-- Contenu :
--   1. public.subscriptions  : essai découverte, Standard, Premium (accès privé)
--   2. public.profiles       : profil de CHAQUE compte (e-mail / mot de passe),
--                              créé automatiquement par trigger à l’inscription ;
--                              colonnes publiques lisibles (RLS SELECT), e-mail
--                              jamais exposé, champs privés via get_my_profile()
--                              (RPC propriétaire, auth.uid())
--   3. public.profile_photos : publications photo/story/avatar (URLs Vercel Blob,
--                              Supabase Storage ou VPS) ; lecture publique
--   4. Trigger auth.users    : handle_new_user + rattrapage des comptes existants
--   5. Bucket safsey-photos  : ancien stockage Supabase Storage (repli/reste actif)
--
-- Vercel Blob (photos compressées côté client, accès public) :
--   variables Vercel : BLOB_READ_WRITE_TOKEN (store Blob, quota 1 Go)
--                      NEXT_PUBLIC_SUPABASE_URL / NEXT_PUBLIC_SUPABASE_ANON_KEY
--   STORAGE_PROVIDER=auto (défaut) choisit Blob dès que le jeton est présent.
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- 1. Abonnements (privé : chaque membre ne lit et n’écrit que sa ligne)
-- ---------------------------------------------------------------------------

-- Si une ancienne table « subscriptions » existe (essai de 30 jours),
-- exécutez d’abord :
--   drop table if exists public.subscriptions;

create table if not exists public.subscriptions (
  user_id uuid primary key references auth.users (id) on delete cascade,
  -- trial   : journée découverte après l’inscription (1 jour, consultation seule)
  -- locked  : paiement requis (essai terminé ou jamais abonné)
  -- active  : abonnement payé en cours (30 jours payés + 3 jours offerts)
  -- expired : accès arrivé à échéance
  status text not null default 'trial' check (status in ('trial', 'locked', 'active', 'expired')),
  plan text not null default 'trial' check (plan in ('trial', 'locked', 'paid')),
  -- Formule active : Standard (500 FCFA homme / 350 FCFA femme) ou Premium (1 000 / 700 FCFA).
  tier text not null default 'standard' check (tier in ('standard', 'premium')),
  started_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '1 day'),
  free_days_per_month integer not null default 3 check (free_days_per_month between 0 and 10),
  updated_at timestamptz not null default now()
);

-- Migration d’une table déjà installée : ajoute la formule sans perte de données.
alter table public.subscriptions add column if not exists tier text not null default 'standard';
alter table public.subscriptions drop constraint if exists subscriptions_tier_check;
alter table public.subscriptions add constraint subscriptions_tier_check check (tier in ('standard', 'premium'));

alter table public.subscriptions enable row level security;

drop policy if exists "subscriptions_select_own" on public.subscriptions;
create policy "subscriptions_select_own"
  on public.subscriptions for select
  using (auth.uid() = user_id);

drop policy if exists "subscriptions_insert_own" on public.subscriptions;
create policy "subscriptions_insert_own"
  on public.subscriptions for insert
  with check (auth.uid() = user_id);

-- Le propriétaire peut mettre à jour sa ligne ; en pratique, seul l’admin
-- déclenche l’activation après validation du dépôt Orange Money / Wave.
drop policy if exists "subscriptions_update_own" on public.subscriptions;
create policy "subscriptions_update_own"
  on public.subscriptions for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- Pas de politique de suppression : la ligne disparaît avec l’identité auth.

-- ---------------------------------------------------------------------------
-- 2. Profils publics — un compte = une ligne, même sans photo
-- ---------------------------------------------------------------------------

create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  -- E-mail conservé pour l’administration uniquement : aucune colonne email
  -- n’est accordée aux rôles anon / authenticated (voir GRANT ci-dessous).
  email text,
  name text not null default 'Membre',
  username text not null default 'membre',
  avatar_url text,
  bio text not null default '',
  age integer check (age is null or (age >= 18 and age <= 80)),
  gender text check (gender is null or gender in ('male', 'female')),
  country text,
  city text,
  quartier text,
  -- Centres d’intérêt : lecture publique (comme le reste du profil public).
  interests jsonb not null default '[]'::jsonb
    constraint profiles_interests_array_check check (jsonb_typeof(interests) = 'array'),
  -- Champs privés : jamais accordés en SELECT direct, lus via get_my_profile().
  looking_for text
    constraint profiles_looking_for_check check (looking_for is null or looking_for in ('serious', 'marriage', 'night', 'friendship')),
  onboarding_completed boolean not null default false,
  discovery jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Migration d’une table déjà installée : ajoute les nouvelles colonnes sans
-- perte de données (ré-exécutable).
alter table public.profiles add column if not exists interests jsonb not null default '[]'::jsonb;
alter table public.profiles add column if not exists looking_for text;
alter table public.profiles add column if not exists onboarding_completed boolean not null default false;
alter table public.profiles add column if not exists discovery jsonb;
alter table public.profiles drop constraint if exists profiles_interests_array_check;
alter table public.profiles add constraint profiles_interests_array_check check (jsonb_typeof(interests) = 'array');
alter table public.profiles drop constraint if exists profiles_looking_for_check;
alter table public.profiles add constraint profiles_looking_for_check
  check (looking_for is null or looking_for in ('serious', 'marriage', 'night', 'friendship'));

-- Anciens profils déjà complets (âge, genre, ville, quartier, nom) : le parcours
-- post-inscription est considéré comme terminé, il ne leur sera pas réimposé.
update public.profiles
set onboarding_completed = true
where onboarding_completed = false
  and age is not null
  and gender in ('male', 'female')
  and nullif(btrim(coalesce(city, '')), '') is not null
  and nullif(btrim(coalesce(quartier, '')), '') is not null
  and nullif(btrim(coalesce(name, '')), '') is not null
  and btrim(name) <> 'Membre';

create index if not exists profiles_created_at_idx on public.profiles (created_at desc);
create index if not exists profiles_username_idx on public.profiles (username);
-- Recherche insensible à la casse et aux accents (normalisation NFD côté app en
-- plus ; cet index accélère les recherches ILIKE simples).
create index if not exists profiles_name_lower_idx on public.profiles (lower(name));

alter table public.profiles enable row level security;

-- Tout le monde (visiteur anon compris) peut lire les colonnes publiques des
-- profils (les GRANT par colonne ci-dessous limitent ce qui est réellement lisible).
drop policy if exists "profiles_public_read" on public.profiles;
create policy "profiles_public_read"
  on public.profiles for select
  to anon, authenticated
  using (true);

-- Le membre connecté lit toujours sa propre fiche (colonnes publiques ; les
-- champs privés ne sont accessibles que par la RPC get_my_profile()).
drop policy if exists "profiles_select_own" on public.profiles;
create policy "profiles_select_own"
  on public.profiles for select
  to authenticated
  using (auth.uid() = id);

-- Un membre connecté ne crée que sa propre ligne (secours si le trigger n’a pas tourné).
drop policy if exists "profiles_insert_own" on public.profiles;
create policy "profiles_insert_own"
  on public.profiles for insert
  to authenticated
  with check (auth.uid() = id);

-- Un membre connecté ne modifie que sa propre ligne.
drop policy if exists "profiles_update_own" on public.profiles;
create policy "profiles_update_own"
  on public.profiles for update
  to authenticated
  using (auth.uid() = id)
  with check (auth.uid() = id);

-- Aucune politique de suppression : la ligne disparaît avec le compte auth.

-- Privilèges par colonne : l’e-mail n’est JAMAIS lisible par le client public.
-- Les champs privés (looking_for, onboarding_completed, discovery) ne sont
-- jamais accordés en SELECT direct : seule la RPC get_my_profile() les renvoie
-- au propriétaire connecté. interests reste lisible publiquement.
revoke all on table public.profiles from anon, authenticated;
grant select (id, name, username, avatar_url, bio, age, gender, country, city, quartier, interests, created_at, updated_at)
  on table public.profiles to anon, authenticated;
grant insert (id, email, name, username, avatar_url, bio, age, gender, country, city, quartier, interests, looking_for, onboarding_completed, discovery, created_at)
  on table public.profiles to authenticated;
grant update (name, username, avatar_url, bio, age, gender, country, city, quartier, interests, looking_for, onboarding_completed, discovery, updated_at)
  on table public.profiles to authenticated;

-- RPC propriétaire : renvoie uniquement la ligne du compte connecté
-- (auth.uid()), avec les champs privés inclus. SECURITY DEFINER contourne les
-- GRANT par colonne, mais le filtre auth.uid() interdit toute lecture d’autrui.
create or replace function public.get_my_profile()
returns setof public.profiles
language sql
stable
security definer
set search_path = public
as $$
  select * from public.profiles where id = auth.uid();
$$;

revoke all on function public.get_my_profile() from public;
revoke all on function public.get_my_profile() from anon;
grant execute on function public.get_my_profile() to authenticated;

-- ---------------------------------------------------------------------------
-- 3. Publications photo (URLs publiques Vercel Blob / Supabase Storage / VPS)
-- ---------------------------------------------------------------------------

create table if not exists public.profile_photos (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  url text not null check (url ~* '^https://'),
  caption text not null default '',
  -- photo  : galerie publique du profil
  -- story  : story de 24 h (conservée hors galerie publique)
  -- avatar : photo de profil (l’URL affichée reste profiles.avatar_url)
  kind text not null default 'photo' check (kind in ('photo', 'story', 'avatar')),
  created_at timestamptz not null default now()
);

create index if not exists profile_photos_user_created_idx
  on public.profile_photos (user_id, kind, created_at desc);

alter table public.profile_photos enable row level security;

-- Lecture publique : toutes les photos publiées (galerie, recherche, fil).
drop policy if exists "profile_photos_public_read" on public.profile_photos;
create policy "profile_photos_public_read"
  on public.profile_photos for select
  to anon, authenticated
  using (true);

-- Un membre connecté n’enregistre une photo que pour son propre profil.
drop policy if exists "profile_photos_insert_own" on public.profile_photos;
create policy "profile_photos_insert_own"
  on public.profile_photos for insert
  to authenticated
  with check (auth.uid() = user_id);

-- Suppression limitée à ses propres photos.
drop policy if exists "profile_photos_delete_own" on public.profile_photos;
create policy "profile_photos_delete_own"
  on public.profile_photos for delete
  to authenticated
  using (auth.uid() = user_id);

revoke all on table public.profile_photos from anon, authenticated;
grant select (id, user_id, url, caption, kind, created_at)
  on table public.profile_photos to anon, authenticated;
grant insert (user_id, url, caption, kind)
  on table public.profile_photos to authenticated;
grant delete on table public.profile_photos to authenticated;

-- ---------------------------------------------------------------------------
-- 4. Création automatique du profil à l’inscription (e-mail / mot de passe)
--    Le trigger s’exécute après l’insertion dans auth.users, sans attendre la
--    première visite de l’application : le compte apparaît donc tout de suite
--    dans la recherche publique, même sans photo ni confirmation d’e-mail.
--    La connexion ne crée jamais de ligne : seule l’inscription (ou la
--    complétion explicite du parcours) peut en ajouter une.
-- ---------------------------------------------------------------------------

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  meta jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb);
  raw_name text;
  clean_name text;
  base_slug text;
  age_value integer;
  gender_value text;
  avatar_value text;
begin
  raw_name := coalesce(
    nullif(btrim(meta->>'name'), ''),
    nullif(btrim(meta->>'full_name'), ''),
    nullif(split_part(coalesce(new.email, ''), '@', 1), ''),
    'Membre'
  );
  clean_name := left(raw_name, 40);

  base_slug := btrim(lower(regexp_replace(raw_name, '[^a-zA-Z0-9]+', '_', 'g')), '_');
  if base_slug = '' then base_slug := 'membre'; end if;
  base_slug := left(base_slug, 24);

  if coalesce(meta->>'age', '') ~ '^[0-9]{1,2}$' then
    age_value := (meta->>'age')::integer;
    if age_value < 18 or age_value > 80 then age_value := null; end if;
  end if;

  gender_value := case when meta->>'gender' in ('male', 'female') then meta->>'gender' else null end;

  avatar_value := coalesce(nullif(meta->>'avatar_url', ''), '');
  if avatar_value = '' or avatar_value !~* '^https://' then avatar_value := null; end if;

  insert into public.profiles (id, email, name, username, avatar_url, bio, age, gender, country, city, quartier, interests, looking_for, onboarding_completed, discovery, created_at, updated_at)
  values (
    new.id,
    new.email,
    clean_name,
    base_slug || '_' || left(replace(new.id::text, '-', ''), 6),
    left(avatar_value, 1500),
    '',
    age_value,
    gender_value,
    nullif(left(coalesce(meta->>'country', ''), 8), ''),
    nullif(left(btrim(coalesce(meta->>'city', '')), 60), ''),
    nullif(left(btrim(coalesce(meta->>'quartier', '')), 60), ''),
    '[]'::jsonb,
    null,
    false,
    null,
    coalesce(new.created_at, now()),
    now()
  )
  on conflict (id) do nothing;

  return new;
exception when others then
  -- Ne jamais bloquer la création du compte auth si le profil échoue :
  -- l’application crée la fiche à l’inscription si le trigger n’a pas tourné.
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Rattrapage : crée les profils manquants pour les comptes déjà inscrits.
insert into public.profiles (id, email, name, username, avatar_url, bio, age, gender, country, city, quartier, created_at, updated_at)
select
  u.id,
  u.email,
  left(coalesce(
    nullif(btrim(u.raw_user_meta_data->>'name'), ''),
    nullif(btrim(u.raw_user_meta_data->>'full_name'), ''),
    nullif(split_part(coalesce(u.email, ''), '@', 1), ''),
    'Membre'
  ), 40),
  left(coalesce(nullif(btrim(lower(regexp_replace(
    coalesce(nullif(btrim(u.raw_user_meta_data->>'name'), ''), nullif(btrim(u.raw_user_meta_data->>'full_name'), ''), nullif(split_part(coalesce(u.email, ''), '@', 1), ''), 'membre')
  , '[^a-zA-Z0-9]+', '_', 'g')), '_'), ''), 'membre'), 24) || '_' || left(replace(u.id::text, '-', ''), 6),
  case when coalesce(u.raw_user_meta_data->>'avatar_url', '') ~* '^https://'
    then left(u.raw_user_meta_data->>'avatar_url', 1500) else null end,
  '',
  case when coalesce(u.raw_user_meta_data->>'age', '') ~ '^[0-9]{1,2}$'
    then case when (u.raw_user_meta_data->>'age')::integer between 18 and 80
      then (u.raw_user_meta_data->>'age')::integer else null end
    else null end,
  case when u.raw_user_meta_data->>'gender' in ('male', 'female') then u.raw_user_meta_data->>'gender' else null end,
  nullif(left(coalesce(u.raw_user_meta_data->>'country', ''), 8), ''),
  nullif(left(btrim(coalesce(u.raw_user_meta_data->>'city', '')), 60), ''),
  nullif(left(btrim(coalesce(u.raw_user_meta_data->>'quartier', '')), 60), ''),
  coalesce(u.created_at, now()),
  now()
from auth.users u
on conflict (id) do nothing;

-- ---------------------------------------------------------------------------
-- 5. Stockage Supabase Storage (repli si Vercel Blob n’est pas configuré)
--    Bucket public « safsey-photos » (1 Go inclus).
-- ---------------------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('safsey-photos', 'safsey-photos', true, 8388608, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- Lecture publique des photos du bucket.
drop policy if exists "safsey_photos_public_read" on storage.objects;
create policy "safsey_photos_public_read"
  on storage.objects for select
  using (bucket_id = 'safsey-photos');

-- Envoi : un membre connecté écrit uniquement dans son dossier `<user_id>/`.
drop policy if exists "safsey_photos_insert_own" on storage.objects;
create policy "safsey_photos_insert_own"
  on storage.objects for insert
  to authenticated
  with check (bucket_id = 'safsey-photos' and (storage.foldername(name))[1] = auth.uid()::text);

-- Remplacement / suppression : uniquement ses propres fichiers.
drop policy if exists "safsey_photos_update_own" on storage.objects;
create policy "safsey_photos_update_own"
  on storage.objects for update
  to authenticated
  using (bucket_id = 'safsey-photos' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "safsey_photos_delete_own" on storage.objects;
create policy "safsey_photos_delete_own"
  on storage.objects for delete
  to authenticated
  using (bucket_id = 'safsey-photos' and (storage.foldername(name))[1] = auth.uid()::text);
