-- BLOQUEIO DE AGENDA PELO PAINEL (FOLGA, FERIADO, FÉRIAS)
-- Objetivo: o dono ou administrador bloqueia um período da agenda, de um profissional ou da empresa toda,
-- e fica sabendo na hora quais atendimentos já marcados caem dentro do período.
-- Regras: só dono e administrador; o fim vem depois do início; o profissional precisa ser da empresa.
-- O bloqueio não cancela nada sozinho: os atendimentos já marcados continuam e voltam na resposta,
-- para a equipe decidir se remarca ou cancela cada um.

-- Entrada: empresa, profissional (null = empresa toda), início, fim e motivo opcional.
-- Saída: JSON com o id do bloqueio e a lista de atendimentos ativos que ele atravessa.
create or replace function public.app_create_availability_exception(
  p_company_id uuid,
  p_employee_id uuid,
  p_starts_at timestamptz,
  p_ends_at timestamptz,
  p_reason text default null
)
returns json
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid; -- id do bloqueio criado
  v_reason text := nullif(btrim(p_reason), ''); -- motivo sem espaços nas pontas; vazio vira null
  v_conflicts json; -- atendimentos ativos dentro do período
begin
  if auth.uid() is null then
    raise exception 'não autenticado' using errcode = '28000';
  end if;

  if not public.is_member_of(p_company_id, array['owner', 'admin']) then
    raise exception 'sem permissão' using errcode = '42501';
  end if;

  if p_starts_at is null or p_ends_at is null or p_ends_at <= p_starts_at then
    raise exception 'período inválido' using errcode = '22023';
  end if;

  if char_length(coalesce(v_reason, '')) > 120 then
    raise exception 'motivo muito longo' using errcode = '22023';
  end if;

  -- O vínculo composto da tabela recusa profissional de outra empresa, mas a mensagem do banco é técnica.
  if p_employee_id is not null and not exists (
    select 1 from public.employees e where e.id = p_employee_id and e.company_id = p_company_id
  ) then
    raise exception 'profissional inválido' using errcode = 'P0002';
  end if;

  insert into public.availability_exceptions (company_id, employee_id, starts_at, ends_at, reason)
  values (p_company_id, p_employee_id, p_starts_at, p_ends_at, v_reason)
  returning id into v_id;

  -- Atendimentos ainda ativos (não cancelados, concluídos nem faltas) que atravessam o bloqueio.
  select coalesce(json_agg(json_build_object(
    'id', a.id,
    'starts_at', a.starts_at,
    'ends_at', a.ends_at,
    'employee_id', a.employee_id
  ) order by a.starts_at), '[]'::json)
  into v_conflicts
  from public.appointments a
  where a.company_id = p_company_id
    and a.status in ('pending_confirmation', 'confirmed')
    and (p_employee_id is null or a.employee_id = p_employee_id)
    and tstzrange(a.starts_at, a.ends_at, '[)') && tstzrange(p_starts_at, p_ends_at, '[)');

  return json_build_object('id', v_id, 'conflicts', v_conflicts);
end;
$$;

revoke execute on function public.app_create_availability_exception(uuid, uuid, timestamptz, timestamptz, text) from public, anon;
grant execute on function public.app_create_availability_exception(uuid, uuid, timestamptz, timestamptz, text) to authenticated;
