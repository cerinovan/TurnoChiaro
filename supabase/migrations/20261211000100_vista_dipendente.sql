-- Vista dei dipendenti: un account «dipendente» è collegato a una persona e legge SOLO i turni pubblicati,
-- tramite la funzione published_roster. Le tabelle restano chiuse: has_role() senza ruoli espliciti vale
-- solo per amministratore e pianificatore, quindi nessuna politica esistente si apre ai dipendenti.

alter table memberships add column employee_id uuid;
alter table memberships add constraint memberships_employee_fk foreign key (company_id, employee_id) references employees (company_id, id);
alter table memberships add constraint dipendente_collegato check (role <> 'dipendente' or employee_id is not null);
create unique index one_account_per_employee on memberships (company_id, employee_id) where employee_id is not null;

create function is_member(p_company uuid) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from memberships m where m.company_id = p_company and m.user_id = auth.uid() and m.active);
$$;

-- Le aziende dell'utente collegato, con il ruolo (anche «dipendente», che non legge la tabella memberships).
create function my_memberships()
returns table (company_id uuid, role member_role, name text, status text, employee_id uuid)
language sql stable security definer set search_path = public as $$
  select m.company_id, m.role, c.name, c.status, m.employee_id from memberships m join companies c on c.id = m.company_id
  where m.user_id = auth.uid() and m.active order by c.name;
$$;

-- Turni pubblicati di un'azienda, per qualsiasi membro attivo. Delle persone espone solo nome e stato:
-- niente ore obiettivo, disponibilità, limiti o note. Delle versioni, solo quelle pubblicate.
create function published_roster(p_company uuid) returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not is_member(p_company) then raise exception 'Azienda non trovata' using errcode = 'P0002'; end if;
  return jsonb_build_object(
    'company', (select jsonb_build_object('id', id, 'name', name, 'status', status, 'settings', settings) from companies where id = p_company),
    'me', (select employee_id from memberships where company_id = p_company and user_id = auth.uid()),
    'stores', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'code', code, 'name', name, 'active', active, 'opening', opening,
      'exceptions', exceptions, 'overlap_days', overlap_days, 'template_ids', template_ids, 'staff_per_slot', staff_per_slot) order by name)
      from stores where company_id = p_company), '[]'),
    'employees', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'first_name', first_name, 'last_name', last_name, 'active', active,
      'base_store_id', base_store_id) order by first_name, last_name) from employees where company_id = p_company), '[]'),
    'templates', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'store_id', store_id, 'name', name, 'start_min', start_min,
      'end_min', end_min, 'type', type, 'enabled', enabled)) from shift_templates where company_id = p_company), '[]'),
    'schedules', coalesce((select jsonb_agg(jsonb_build_object('week_start', s.week_start, 'version', s.version, 'published_at', s.published_at,
      'shifts', coalesce((select jsonb_agg(jsonb_build_object('employee_id', x.employee_id, 'store_id', x.store_id, 'date', x.date,
        'template_id', x.template_id, 'start_min', x.start_min, 'end_min', x.end_min, 'kind', x.kind) order by x.date, x.start_min)
        from shifts x where x.schedule_id = s.id), '[]')) order by s.week_start)
      from schedules s where s.company_id = p_company and s.status = 'pubblicato'), '[]')
  );
end $$;

drop function company_members(uuid);
create function company_members(p_company uuid)
returns table (user_id uuid, email text, role member_role, active boolean, employee_id uuid) language sql stable security definer set search_path = public as $$
  select m.user_id, u.email::text, m.role, m.active, m.employee_id from memberships m join auth.users u on u.id = m.user_id
  where m.company_id = p_company and has_role(p_company) order by u.email;
$$;

-- Aggiunge un utente già registrato. Per un dipendente serve la persona a cui collegarlo.
drop function add_member(uuid, text, member_role);
create function add_member(p_company uuid, p_email text, p_role member_role, p_employee uuid default null)
returns void language plpgsql security definer set search_path = public as $$
declare uid uuid; emp text;
begin
  if not is_admin(p_company) then raise exception 'Solo un amministratore può aggiungere utenti' using errcode = '42501'; end if;
  select id into uid from auth.users where lower(email) = lower(trim(p_email));
  if uid is null then raise exception 'Nessun account con questa email: la persona deve prima registrarsi' using errcode = 'P0002'; end if;
  if p_role = 'dipendente' then
    select first_name || ' ' || last_name into emp from employees where id = p_employee and company_id = p_company;
    if emp is null then raise exception 'Scegli la persona a cui collegare il dipendente' using errcode = '22023'; end if;
  elsif p_employee is not null then
    raise exception 'Solo un dipendente si collega a una persona' using errcode = '22023';
  end if;
  if exists (select 1 from memberships where company_id = p_company and employee_id = p_employee and user_id <> uid) then
    raise exception 'Questa persona ha già un account collegato' using errcode = '23505';
  end if;
  insert into memberships (company_id, user_id, role, employee_id) values (p_company, uid, p_role, p_employee)
    on conflict (company_id, user_id) do update set role = excluded.role, employee_id = excluded.employee_id, active = true;
  insert into audit (company_id, user_id, action) values (p_company, auth.uid(),
    format('Utente %s aggiunto come %s', p_email, p_role) || coalesce(' (' || emp || ')', ''));
end $$;

grant execute on function is_member, my_memberships, published_roster, company_members, add_member to authenticated;
