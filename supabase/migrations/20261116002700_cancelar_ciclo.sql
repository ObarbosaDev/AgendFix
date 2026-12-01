-- CANCELAR O CICLO DE ATENDIMENTOS
-- Objetivo: encerrar um cliente fixo de uma vez (ex.: parou o contrato), cancelando todos os atendimentos
-- futuros do ciclo, sem precisar cancelar um por um.
-- Regras: só dono, administrador e equipe; só cancela atendimento ainda aberto e que não começou;
-- o que já foi concluído, faltou ou foi cancelado fica como está.
-- O cancelamento passa pela mesma mudança de status dos outros, então os avisos da fila de espera funcionam.

-- Entrada: id do ciclo.
-- Saída: JSON com quantos atendimentos foram cancelados.
create function public.app_cancel_recurring_series(p_series_id uuid)
returns json
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_company_id uuid; -- empresa do ciclo
  v_count integer; -- atendimentos cancelados
begin
  if auth.uid() is null then
    raise exception 'não autenticado' using errcode = '28000';
  end if;

  select s.company_id into v_company_id from public.recurring_series s where s.id = p_series_id;
  if not found then
    raise exception 'ciclo não encontrado' using errcode = 'P0002';
  end if;

  if not public.is_member_of(v_company_id, array['owner', 'admin', 'member']) then
    raise exception 'sem permissão' using errcode = '42501';
  end if;

  update public.appointments
  set status = 'cancelled'
  where series_id = p_series_id
    and status in ('pending_confirmation', 'confirmed')
    and starts_at > now();
  get diagnostics v_count = row_count;

  return json_build_object('cancelled', v_count);
end;
$$;

revoke execute on function public.app_cancel_recurring_series(uuid) from public, anon;
grant execute on function public.app_cancel_recurring_series(uuid) to authenticated;
