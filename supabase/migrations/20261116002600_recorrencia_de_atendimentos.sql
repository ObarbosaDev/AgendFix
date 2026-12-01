-- ATENDIMENTOS RECORRENTES (CLIENTES FIXOS)
-- Objetivo: marcar de uma vez um ciclo de atendimentos para o mesmo cliente, no mesmo horário, a cada
-- 7, 14 ou 28 dias (ex.: piscineiro toda semana, aula quinzenal).
-- Regras: só dono, administrador e equipe; cada data é checada contra bloqueios de agenda, outros atendimentos
-- do profissional e o expediente dele. A data que não der é pulada e devolvida com o motivo, e as outras são
-- criadas. Se nenhuma data servir, nada é criado. A escrita na tabela é só pela função.
-- Cancelar o ciclo inteiro vem na migration seguinte (20261116002700).

create table public.recurring_series (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id) on delete cascade, -- empresa do ciclo
  customer_id uuid not null, -- cliente do ciclo
  service_id uuid not null, -- serviço repetido
  employee_id uuid not null, -- profissional que atende
  interval_days integer not null check (interval_days in (7, 14, 28)), -- semanal, quinzenal ou a cada 4 semanas
  occurrences integer not null check (occurrences between 2 and 52), -- quantas datas foram pedidas
  first_starts_at timestamptz not null, -- início da primeira data
  created_at timestamptz not null default now(),
  foreign key (customer_id, company_id) references public.customers (id, company_id) on delete cascade, -- cliente da mesma empresa
  foreign key (service_id, company_id) references public.services (id, company_id) on delete cascade, -- serviço da mesma empresa
  foreign key (employee_id, company_id) references public.employees (id, company_id) on delete cascade -- profissional da mesma empresa
);

create index recurring_series_customer_idx on public.recurring_series (customer_id, created_at);

-- Liga cada atendimento ao ciclo de que veio. Se o ciclo for apagado, os atendimentos continuam.
alter table public.appointments add column series_id uuid references public.recurring_series (id) on delete set null;
create index appointments_series_idx on public.appointments (series_id) where series_id is not null;

alter table public.recurring_series enable row level security;

-- As tabelas novas nascem com todas as permissões para usuário logado; deixa só leitura.
revoke insert, update, delete on public.recurring_series from authenticated;
grant select on public.recurring_series to authenticated;

create policy recurring_series_select on public.recurring_series
  for select to authenticated using (public.is_member_of(company_id));

-- Cria o ciclo e os atendimentos.
-- Entrada: cliente, serviço, profissional, início da primeira data, intervalo em dias (7, 14 ou 28) e quantas datas.
-- Saída: JSON com o id do ciclo, os atendimentos criados e as datas puladas com o motivo
-- ('bloqueio', 'ocupado' ou 'fora do expediente').
create function public.app_create_recurring_appointments(
  p_customer_id uuid,
  p_service_id uuid,
  p_employee_id uuid,
  p_first_starts_at timestamptz,
  p_interval_days integer,
  p_occurrences integer
)
returns json
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_company_id uuid; -- empresa do cliente
  v_timezone text; -- fuso da empresa
  v_duration integer; -- duração do serviço, em minutos
  v_series_id uuid; -- ciclo criado
  v_local_first timestamp; -- primeira data no relógio da empresa
  v_start timestamptz; -- início da data atual do ciclo
  v_end timestamptz; -- fim da data atual
  v_local timestamp; -- início da data atual no relógio da empresa
  v_appointment_id uuid; -- atendimento criado
  v_reason text; -- motivo de pular a data
  v_created jsonb := '[]'::jsonb; -- atendimentos criados
  v_skipped jsonb := '[]'::jsonb; -- datas puladas
  i integer; -- posição da data no ciclo
begin
  if auth.uid() is null then
    raise exception 'não autenticado' using errcode = '28000';
  end if;

  select c.company_id, co.timezone into v_company_id, v_timezone
  from public.customers c
  join public.companies co on co.id = c.company_id
  where c.id = p_customer_id;
  if not found then
    raise exception 'cliente não encontrado' using errcode = 'P0002';
  end if;

  if not public.is_member_of(v_company_id, array['owner', 'admin', 'member']) then
    raise exception 'sem permissão' using errcode = '42501';
  end if;

  select sv.duration_minutes into v_duration
  from public.services sv
  where sv.id = p_service_id and sv.company_id = v_company_id and sv.active;
  if not found then
    raise exception 'serviço inválido' using errcode = 'P0002';
  end if;

  perform 1
  from public.employees e
  join public.employee_services es on es.employee_id = e.id and es.service_id = p_service_id
  where e.id = p_employee_id and e.company_id = v_company_id and e.active;
  if not found then
    raise exception 'profissional não atende este serviço' using errcode = 'P0002';
  end if;

  if p_interval_days is null or p_interval_days not in (7, 14, 28) then
    raise exception 'frequência inválida' using errcode = '22023';
  end if;
  if p_occurrences is null or p_occurrences < 2 or p_occurrences > 52 then
    raise exception 'número de ocorrências inválido' using errcode = '22023';
  end if;
  if p_first_starts_at is null or p_first_starts_at <= now() then
    raise exception 'horário no passado' using errcode = '22023';
  end if;

  insert into public.recurring_series (company_id, customer_id, service_id, employee_id, interval_days, occurrences, first_starts_at)
  values (v_company_id, p_customer_id, p_service_id, p_employee_id, p_interval_days, p_occurrences, p_first_starts_at)
  returning id into v_series_id;

  -- A conta de dias é feita no relógio da empresa, para o horário não deslizar se o fuso mudar de regra.
  v_local_first := p_first_starts_at at time zone v_timezone;

  for i in 0 .. p_occurrences - 1 loop
    v_local := v_local_first + make_interval(days => i * p_interval_days);
    v_start := v_local at time zone v_timezone;
    v_end := v_start + make_interval(mins => v_duration);
    v_reason := null;

    -- Bloqueio de agenda (da empresa toda ou do profissional).
    if exists (
      select 1 from public.availability_exceptions x
      where x.company_id = v_company_id
        and (x.employee_id is null or x.employee_id = p_employee_id)
        and tstzrange(x.starts_at, x.ends_at, '[)') && tstzrange(v_start, v_end, '[)')
    ) then
      v_reason := 'bloqueio';
    -- Outro atendimento ativo do mesmo profissional.
    elsif exists (
      select 1 from public.appointments a
      where a.employee_id = p_employee_id
        and a.status <> 'cancelled'
        and tstzrange(a.starts_at, a.ends_at, '[)') && tstzrange(v_start, v_end, '[)')
    ) then
      v_reason := 'ocupado';
    -- Dentro do expediente do profissional naquele dia da semana (0 = domingo).
    elsif not exists (
      select 1 from public.working_hours wh
      where wh.employee_id = p_employee_id
        and wh.weekday = extract(dow from v_local)::int
        and wh.start_time <= v_local::time
        and v_local::time + make_interval(mins => v_duration) <= wh.end_time
    ) then
      v_reason := 'fora do expediente';
    end if;

    if v_reason is null then
      begin
        insert into public.appointments (company_id, employee_id, service_id, customer_id, starts_at, ends_at, status, series_id)
        values (v_company_id, p_employee_id, p_service_id, p_customer_id, v_start, v_end, 'confirmed', v_series_id)
        returning id into v_appointment_id;
        v_created := v_created || jsonb_build_array(jsonb_build_object('id', v_appointment_id, 'starts_at', v_start));
      exception when exclusion_violation then
        -- Alguém ocupou o horário entre a checagem e a gravação.
        v_reason := 'ocupado';
      end;
    end if;

    if v_reason is not null then
      v_skipped := v_skipped || jsonb_build_array(jsonb_build_object('starts_at', v_start, 'reason', v_reason));
    end if;
  end loop;

  -- Sem nenhuma data possível, não deixa um ciclo vazio para trás.
  if jsonb_array_length(v_created) = 0 then
    raise exception 'nenhum horário disponível' using errcode = 'P0001';
  end if;

  return json_build_object('series_id', v_series_id, 'created', v_created, 'skipped', v_skipped);
end;
$$;

revoke execute on function public.app_create_recurring_appointments(uuid, uuid, uuid, timestamptz, integer, integer) from public, anon;
grant execute on function public.app_create_recurring_appointments(uuid, uuid, uuid, timestamptz, integer, integer) to authenticated;
