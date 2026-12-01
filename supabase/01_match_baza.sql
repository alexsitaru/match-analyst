-- =====================================================================
-- Match Analyst – conturi, cluburi (echipa de staff), meciuri
-- Același proiect Supabase ca AutoLaZi și Caietul Meseriaș (cont unic).
-- Se poate rula din nou fără probleme (nu șterge date). Aplicat 30 nov 2026.
-- =====================================================================

-- 1) Cluburi: fiecare cont aparține unui singur club (al lui sau al celui care l-a invitat)
create table if not exists public.ma_cluburi (
  id         uuid primary key default gen_random_uuid(),
  nume       text not null default '',
  patron     uuid not null references auth.users(id) on delete cascade,
  echipe     jsonb not null default '[]'::jsonb,   -- echipele salvate (loturi)
  situatii   jsonb not null default '[]'::jsonb,   -- tabla tactică: situațiile salvate
  creat      timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.ma_cluburi enable row level security;

create table if not exists public.ma_membri (
  club_id uuid not null references public.ma_cluburi(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  rol     text not null default 'membru' check (rol in ('patron','membru')),
  email   text,
  intrat  timestamptz not null default now(),
  primary key (club_id, user_id)
);
create unique index if not exists ma_membri_un_club on public.ma_membri(user_id);
alter table public.ma_membri enable row level security;

create table if not exists public.ma_meciuri (
  id         text primary key,
  club_id    uuid not null references public.ma_cluburi(id) on delete cascade,
  creat_de   uuid references auth.users(id) on delete set null,
  data       jsonb not null,
  sters      boolean not null default false,
  updated_at timestamptz not null default now()
);
create index if not exists ma_meciuri_club_upd on public.ma_meciuri(club_id, updated_at);
alter table public.ma_meciuri enable row level security;

create table if not exists public.ma_invitatii (
  cod         text primary key,
  club_id     uuid not null references public.ma_cluburi(id) on delete cascade,
  creat       timestamptz not null default now(),
  expira      timestamptz not null default now() + interval '7 days',
  folosita_de uuid references auth.users(id) on delete set null
);
alter table public.ma_invitatii enable row level security;

-- 2) Funcții ajutătoare
create or replace function public._ma_club_meu() returns uuid
language sql stable security definer set search_path = public as $$
  select club_id from ma_membri where user_id = auth.uid() limit 1;
$$;
create or replace function public._ma_rol() returns text
language sql stable security definer set search_path = public as $$
  select rol from ma_membri where user_id = auth.uid() limit 1;
$$;
-- Planul clubului = abonamentul celui care a făcut clubul, la aplicația 'match'.
-- Planuri: 'antrenor' (1 om), 'club' (până la 6 oameni). Fără abonament: 'free' (planul Date).
-- PERIOADA DE TEST: fără abonament, clubul primește 'club' (tot deschis). La lansare se schimbă în 'free'.
create or replace function public._ma_plan(c uuid) returns text
language sql stable security definer set search_path = public as $$
  select coalesce(
    (select s.plan from app_subscriptions s join ma_cluburi cl on cl.patron = s.user_id
      where cl.id = c and s.app = 'match' and (s.valid_until is null or s.valid_until > now())),
    'club'    -- perioadă de test; la lansare: 'free'
  );
$$;
create or replace function public._ma_max_membri(p text) returns int
language sql immutable as $$
  select case p when 'club' then 6 else 1 end;
$$;
revoke all on function public._ma_plan(uuid) from public, anon, authenticated;

-- 3) Reguli de acces
drop policy if exists "ma cluburi - citesc clubul meu" on public.ma_cluburi;
create policy "ma cluburi - citesc clubul meu" on public.ma_cluburi for select using (id = _ma_club_meu());

drop policy if exists "ma membri - vad colegii" on public.ma_membri;
drop policy if exists "ma membri - scot sau plec" on public.ma_membri;
create policy "ma membri - vad colegii" on public.ma_membri for select using (club_id = _ma_club_meu());
create policy "ma membri - scot sau plec" on public.ma_membri for delete using (
  club_id = _ma_club_meu() and rol = 'membru' and (user_id = auth.uid() or _ma_rol() = 'patron'));

drop policy if exists "ma meciuri - citesc" on public.ma_meciuri;
drop policy if exists "ma meciuri - adaug" on public.ma_meciuri;
drop policy if exists "ma meciuri - modific" on public.ma_meciuri;
create policy "ma meciuri - citesc" on public.ma_meciuri for select using (club_id = _ma_club_meu());
create policy "ma meciuri - adaug" on public.ma_meciuri for insert with check (club_id = _ma_club_meu());
create policy "ma meciuri - modific" on public.ma_meciuri for update
  using (club_id = _ma_club_meu()) with check (club_id = _ma_club_meu());

drop policy if exists "ma invitatii - patronul le vede" on public.ma_invitatii;
drop policy if exists "ma invitatii - patronul le sterge" on public.ma_invitatii;
create policy "ma invitatii - patronul le vede" on public.ma_invitatii for select using (club_id = _ma_club_meu() and _ma_rol() = 'patron');
create policy "ma invitatii - patronul le sterge" on public.ma_invitatii for delete using (club_id = _ma_club_meu() and _ma_rol() = 'patron');

-- 4) Meciuri: data modificării și autorul le pune serverul
create or replace function public._ma_meci_inainte() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.updated_at := now();
  if tg_op = 'INSERT' then new.creat_de := auth.uid(); else new.creat_de := old.creat_de; new.club_id := old.club_id; end if;
  if pg_column_size(new.data) > 3000000 then raise exception 'Meci prea mare' using errcode = 'P0001'; end if;
  return new;
end; $$;
drop trigger if exists ma_meci_inainte on public.ma_meciuri;
create trigger ma_meci_inainte before insert or update on public.ma_meciuri
  for each row execute function public._ma_meci_inainte();

-- 5) Ce poate face aplicația
create or replace function public.ma_info() returns json
language sql stable security definer set search_path = public as $$
  select case when c.id is null then null else json_build_object(
    'club_id', c.id, 'nume', c.nume, 'rol', m.rol, 'plan', _ma_plan(c.id),
    'max_membri', _ma_max_membri(_ma_plan(c.id)), 'updated_at', c.updated_at,
    'valabil_pana', (select s.valid_until from app_subscriptions s where s.user_id = c.patron and s.app = 'match'
                      and (s.valid_until is null or s.valid_until > now()))) end
  from ma_membri m join ma_cluburi c on c.id = m.club_id where m.user_id = auth.uid();
$$;

-- Prima intrare în cont: îmi fac clubul din datele de pe dispozitiv
create or replace function public.ma_creeaza_club(p_nume text, p_echipe jsonb, p_situatii jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
declare cid uuid;
begin
  if auth.uid() is null then raise exception 'Neautentificat'; end if;
  select club_id into cid from ma_membri where user_id = auth.uid();
  if cid is not null then return cid; end if;
  insert into ma_cluburi(nume, patron, echipe, situatii)
    values (coalesce(p_nume,''), auth.uid(), coalesce(p_echipe,'[]'), coalesce(p_situatii,'[]')) returning id into cid;
  insert into ma_membri(club_id, user_id, rol, email)
    values (cid, auth.uid(), 'patron', (select email from auth.users where id = auth.uid()));
  return cid;
end; $$;

-- Echipele salvate și situațiile de pe tablă sunt comune: le poate salva oricine din club
create or replace function public.ma_salveaza_club(p_nume text, p_echipe jsonb, p_situatii jsonb)
returns timestamptz language plpgsql security definer set search_path = public as $$
declare t timestamptz;
begin
  if _ma_club_meu() is null then raise exception 'Fără club' using errcode = 'P0001'; end if;
  if pg_column_size(p_echipe) + pg_column_size(p_situatii) > 2000000 then raise exception 'Prea mare' using errcode = 'P0001'; end if;
  update ma_cluburi set
    nume = case when _ma_rol() = 'patron' then coalesce(p_nume, nume) else nume end,
    echipe = coalesce(p_echipe, echipe), situatii = coalesce(p_situatii, situatii), updated_at = now()
  where id = _ma_club_meu() returning updated_at into t;
  return t;
end; $$;

-- Cel care a făcut clubul invită un coleg (link valabil 7 zile, o singură folosire)
create or replace function public.ma_invita() returns text
language plpgsql security definer set search_path = public as $$
declare c text; cl uuid := _ma_club_meu(); n int;
begin
  if _ma_rol() is distinct from 'patron' then raise exception 'Doar cel care a făcut clubul invită' using errcode = 'P0001'; end if;
  select count(*) into n from ma_membri where club_id = cl;
  if n >= _ma_max_membri(_ma_plan(cl)) then raise exception 'CLUB_PLIN' using errcode = 'P0001'; end if;
  c := substr(md5(random()::text || clock_timestamp()::text || cl::text), 1, 12);
  insert into ma_invitatii(cod, club_id) values (c, cl);
  return c;
end; $$;

-- Colegul acceptă invitația. Dacă avea un club doar al lui (fără colegi), acela se închide.
create or replace function public.ma_accepta_invitatie(p_cod text) returns uuid
language plpgsql security definer set search_path = public as $$
declare inv ma_invitatii%rowtype; vechi uuid; rolv text; colegi int; n int;
begin
  if auth.uid() is null then raise exception 'Neautentificat'; end if;
  select * into inv from ma_invitatii where cod = p_cod for update;
  if inv.cod is null or inv.folosita_de is not null or inv.expira < now() then raise exception 'INVITATIE_INVALIDA' using errcode = 'P0001'; end if;
  select club_id, rol into vechi, rolv from ma_membri where user_id = auth.uid();
  if vechi = inv.club_id then return vechi; end if;
  if vechi is not null then
    if rolv = 'membru' then raise exception 'ESTI_IN_ALT_CLUB' using errcode = 'P0001'; end if;
    select count(*) into colegi from ma_membri where club_id = vechi and user_id <> auth.uid();
    if colegi > 0 then raise exception 'AI_COLEGI' using errcode = 'P0001'; end if;
    delete from ma_cluburi where id = vechi;
  end if;
  select count(*) into n from ma_membri where club_id = inv.club_id;
  if n >= _ma_max_membri(_ma_plan(inv.club_id)) then raise exception 'CLUB_PLIN' using errcode = 'P0001'; end if;
  insert into ma_membri(club_id, user_id, rol, email)
    values (inv.club_id, auth.uid(), 'membru', (select email from auth.users where id = auth.uid()));
  update ma_invitatii set folosita_de = auth.uid() where cod = p_cod;
  return inv.club_id;
end; $$;

-- 6) Permisiuni
grant usage on schema public to anon, authenticated;
grant select, delete on public.ma_membri to authenticated;
grant select on public.ma_cluburi to authenticated;
grant select, insert, update on public.ma_meciuri to authenticated;
grant select, delete on public.ma_invitatii to authenticated;
revoke all on function public.ma_info(), public.ma_creeaza_club(text,jsonb,jsonb), public.ma_salveaza_club(text,jsonb,jsonb),
  public.ma_invita(), public.ma_accepta_invitatie(text) from public, anon;
grant execute on function public.ma_info(), public.ma_creeaza_club(text,jsonb,jsonb), public.ma_salveaza_club(text,jsonb,jsonb),
  public.ma_invita(), public.ma_accepta_invitatie(text) to authenticated;
grant execute on function public._ma_club_meu(), public._ma_rol() to authenticated;

-- Acces gratuit la un plan (funcția comună acorda_plan, din Caietul Meseriaș):
--   select acorda_plan('email@exemplu.ro', 'match', 'club', 365);
--   select acorda_plan('email@exemplu.ro', 'match', 'antrenor', 90);

-- 7) Acces strâns (aplicat separat, 30 nov 2026)
alter function public._ma_max_membri(text) set search_path = public;
revoke execute on function public._ma_club_meu(), public._ma_rol(), public._ma_meci_inainte() from public, anon;
grant execute on function public._ma_club_meu(), public._ma_rol() to authenticated;

-- 8. Ștergere definitivă (01.12.2026): „Șterge meciul” pune sters=true, iar rândul se șterge de tot
create or replace function public._ma_meci_sterge_definitiv() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  delete from public.ma_meciuri where id = new.id;
  return null;
end $$;
revoke all on function public._ma_meci_sterge_definitiv() from public, anon, authenticated;
drop trigger if exists ma_meci_sterge_definitiv on public.ma_meciuri;
create trigger ma_meci_sterge_definitiv after update of sters on public.ma_meciuri
  for each row when (new.sters) execute function public._ma_meci_sterge_definitiv();
delete from public.ma_meciuri where sters;
