-- FILA DE ESPERA
-- Objetivo: quando o dia que o cliente quer está lotado, ele entra na fila e é avisado se um horário vagar.
-- Esta migration cria só a tabela e as permissões. Entrar e sair da fila (20261116002200) e o aviso
-- automático no cancelamento (20261116002300) vêm nas migrations seguintes.
-- Regras: cada telefone entra uma vez por serviço e por dia; a equipe vê e remove, mas não cria nem edita
-- (quem cria é a função pública, que aplica os limites); o visitante não lê nada direto da tabela.

create table public.waitlist_entries (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id) on delete cascade, -- empresa da fila
  service_id uuid not null, -- serviço que o cliente quer
  employee_id uuid, -- profissional preferido; null = qualquer um
  wanted_date date not null, -- dia desejado, no fuso da empresa
  customer_name text not null check (char_length(btrim(customer_name)) >= 2), -- nome informado
  phone text not null check (phone ~ '^\+[0-9]{12,13}$'), -- telefone com +55 e só dígitos
  email text, -- e-mail opcional, para o aviso
  status text not null default 'waiting' check (status in ('waiting', 'notified')), -- aguardando ou já avisado
  token_hash text not null unique, -- hash SHA-256 do token que permite sair da fila
  created_at timestamptz not null default now(),
  notified_at timestamptz, -- quando o aviso foi registrado
  check ((status = 'notified') = (notified_at is not null)), -- avisado sempre tem data do aviso
  foreign key (service_id, company_id) references public.services (id, company_id) on delete cascade, -- serviço da mesma empresa
  foreign key (employee_id, company_id) references public.employees (id, company_id) on delete cascade -- profissional da mesma empresa
);

-- Um telefone não entra duas vezes na fila do mesmo serviço, no mesmo dia e com o mesmo profissional.
-- coalesce troca o "qualquer profissional" (null) por um valor fixo, porque null nunca é igual a null.
create unique index waitlist_entries_unique_waiting_idx
  on public.waitlist_entries (company_id, phone, service_id, wanted_date, coalesce(employee_id, '00000000-0000-0000-0000-000000000000'::uuid))
  where status = 'waiting';

-- Busca de quem espera por um dia, usada no aviso do cancelamento e na tela da equipe.
create index waitlist_entries_company_date_idx on public.waitlist_entries (company_id, wanted_date, created_at);

alter table public.waitlist_entries enable row level security;

-- Leitura para todos os membros da empresa. Escrever direto não é permitido: criar passa pela função pública.
-- As tabelas novas nascem com todas as permissões para usuário logado; tira insert e update de forma explícita,
-- para a tentativa falhar com erro em vez de só não encontrar linha.
revoke insert, update on public.waitlist_entries from authenticated;
grant select, delete on public.waitlist_entries to authenticated;

create policy waitlist_entries_select on public.waitlist_entries
  for select to authenticated using (public.is_member_of(company_id));

-- A equipe remove quem já foi atendido ou desistiu. Leitor só consulta.
create policy waitlist_entries_delete on public.waitlist_entries
  for delete to authenticated using (public.is_member_of(company_id, array['owner', 'admin', 'member']));
