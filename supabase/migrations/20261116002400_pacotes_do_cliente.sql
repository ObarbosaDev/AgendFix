-- PACOTES DE SESSÕES DO CLIENTE
-- Objetivo: vender um pacote de sessões de um serviço para um cliente (ex.: 8 aulas) e acompanhar o saldo.
-- Esta migration cria a tabela, a ligação com o atendimento e a função de cadastro. O consumo automático
-- de uma sessão, quando o atendimento é concluído, vem na migration seguinte (20261116002500).
-- Regras: só dono, administrador e equipe cadastram; a escrita é só pela função (insert e update revogados);
-- dono e administrador só apagam pacote que ainda não foi usado, para não perder o histórico de consumo.

create table public.customer_packages (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id) on delete cascade, -- empresa do pacote
  customer_id uuid not null, -- cliente que comprou
  service_id uuid not null, -- serviço que o pacote cobre
  total_sessions integer not null check (total_sessions between 1 and 200), -- sessões compradas
  used_sessions integer not null default 0 check (used_sessions >= 0), -- sessões já consumidas
  price numeric(10, 2) check (price >= 0), -- valor cobrado pelo pacote; null = não informado
  expires_at date, -- última data de uso, no fuso da empresa; null = sem validade
  created_at timestamptz not null default now(),
  check (used_sessions <= total_sessions), -- nunca consome mais do que o comprado
  foreign key (customer_id, company_id) references public.customers (id, company_id) on delete cascade, -- cliente da mesma empresa
  foreign key (service_id, company_id) references public.services (id, company_id) on delete cascade -- serviço da mesma empresa
);

-- Busca do pacote que será consumido: por cliente e serviço, só os que ainda têm saldo.
create index customer_packages_customer_service_idx on public.customer_packages (customer_id, service_id) where used_sessions < total_sessions;
create index customer_packages_company_idx on public.customer_packages (company_id, created_at);

-- Guarda qual pacote pagou o atendimento. Se o pacote for apagado, o atendimento continua.
alter table public.appointments add column package_id uuid references public.customer_packages (id) on delete set null;

alter table public.customer_packages enable row level security;

-- As tabelas novas nascem com todas as permissões para usuário logado; deixa só leitura e exclusão.
revoke insert, update on public.customer_packages from authenticated;
grant select, delete on public.customer_packages to authenticated;

create policy customer_packages_select on public.customer_packages
  for select to authenticated using (public.is_member_of(company_id));

-- Só pacote sem nenhuma sessão usada pode ser apagado (cadastro errado). Depois de usado, fica no histórico.
create policy customer_packages_delete on public.customer_packages
  for delete to authenticated using (public.is_member_of(company_id, array['owner', 'admin']) and used_sessions = 0);

-- Cadastra um pacote para um cliente.
-- Entrada: cliente, serviço, número de sessões, preço (opcional) e validade (opcional).
-- Saída: JSON com o id do pacote.
create function public.app_create_package(
  p_customer_id uuid,
  p_service_id uuid,
  p_sessions integer,
  p_price numeric default null,
  p_expires_at date default null
)
returns json
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_company_id uuid; -- empresa do cliente
  v_timezone text; -- fuso da empresa
  v_id uuid; -- pacote criado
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

  perform 1 from public.services s where s.id = p_service_id and s.company_id = v_company_id and s.active;
  if not found then
    raise exception 'serviço inválido' using errcode = 'P0002';
  end if;

  if p_sessions is null or p_sessions < 1 or p_sessions > 200 then
    raise exception 'número de sessões inválido' using errcode = '22023';
  end if;

  if p_price is not null and p_price < 0 then
    raise exception 'preço inválido' using errcode = '22023';
  end if;

  if p_expires_at is not null and p_expires_at < (now() at time zone v_timezone)::date then
    raise exception 'validade no passado' using errcode = '22023';
  end if;

  insert into public.customer_packages (company_id, customer_id, service_id, total_sessions, price, expires_at)
  values (v_company_id, p_customer_id, p_service_id, p_sessions, p_price, p_expires_at)
  returning id into v_id;

  return json_build_object('id', v_id);
end;
$$;

revoke execute on function public.app_create_package(uuid, uuid, integer, numeric, date) from public, anon;
grant execute on function public.app_create_package(uuid, uuid, integer, numeric, date) to authenticated;
