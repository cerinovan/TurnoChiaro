-- Notifiche sul telefono (Web Push): le chiavi del servizio si creano da sole la prima volta (tabella riservata al server),
-- ogni dispositivo registra la propria «iscrizione», e un avviso (tabella notifications) viene inviato una sola volta (pushed_at).

-- Chiavi VAPID: una sola riga, leggibile solo dal servizio (nessun utente, nemmeno amministratore).
create table push_keys (
  id boolean primary key default true check (id),
  public_key text not null,
  private_key text not null,
  created_at timestamptz not null default now()
);
alter table push_keys enable row level security;
revoke all on push_keys from authenticated, anon;
grant all on push_keys to service_role;

-- Un dispositivo = una iscrizione. Si legge e si cancella solo la propria; si scrive con la funzione sotto.
create table push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  user_agent text not null default '',
  created_at timestamptz not null default now(),
  last_ok timestamptz
);
create index on push_subscriptions (user_id);
alter table push_subscriptions enable row level security;
create policy sel on push_subscriptions for select using (user_id = auth.uid());
create policy del on push_subscriptions for delete using (user_id = auth.uid());
revoke all on push_subscriptions from authenticated, anon;
grant select, delete on push_subscriptions to authenticated;
grant all on push_subscriptions to service_role;

-- Registra (o sposta all'utente attuale, se il telefono è condiviso) l'iscrizione di questo dispositivo. Al massimo 10 per utente.
create function save_push_subscription(p_endpoint text, p_p256dh text, p_auth text, p_user_agent text default '') returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Accesso richiesto' using errcode = '42501'; end if;
  if p_endpoint is null or p_endpoint !~ '^https://' or length(p_endpoint) > 1000 or coalesce(length(p_p256dh), 0) not between 20 and 200
     or coalesce(length(p_auth), 0) not between 10 and 100 then
    raise exception 'Iscrizione non valida' using errcode = '22023';
  end if;
  insert into push_subscriptions (user_id, endpoint, p256dh, auth, user_agent)
    values (auth.uid(), p_endpoint, p_p256dh, p_auth, left(coalesce(p_user_agent, ''), 300))
  on conflict (endpoint) do update set user_id = auth.uid(), p256dh = excluded.p256dh, auth = excluded.auth, user_agent = excluded.user_agent, created_at = now();
  delete from push_subscriptions where user_id = auth.uid() and id not in
    (select id from push_subscriptions where user_id = auth.uid() order by created_at desc limit 10);
end $$;
revoke execute on function save_push_subscription from public, anon;
grant execute on function save_push_subscription to authenticated;

-- Avvisi già inviati al telefono.
alter table notifications add column pushed_at timestamptz;

-- Riservata al servizio: prende gli avvisi recenti non ancora inviati, segnandoli subito come inviati (così non partono due volte).
create function claim_push_notifications(p_minutes int default 15)
returns table (id uuid, user_id uuid, company_id uuid, kind text, title text, body text, ref jsonb)
language sql security definer set search_path = public as $$
  update notifications n set pushed_at = now()
  where n.pushed_at is null and n.created_at > now() - make_interval(mins => greatest(1, least(coalesce(p_minutes, 15), 120)))
  returning n.id, n.user_id, n.company_id, n.kind, n.title, n.body, n.ref;
$$;
revoke execute on function claim_push_notifications from public, anon, authenticated;
grant execute on function claim_push_notifications to service_role;
