-- CONSUMO AUTOMÁTICO DO PACOTE
-- Objetivo: quando um atendimento é concluído, descontar uma sessão do pacote do cliente para aquele serviço.
-- Regras: usa o pacote que vence primeiro (sem validade fica por último) e, no empate, o mais antigo;
-- só consome pacote com saldo e dentro da validade na data do atendimento; falta e cancelamento não consomem;
-- cada atendimento consome no máximo uma sessão, e o pacote usado fica gravado no atendimento.
-- Como é um gatilho na mudança de status, cobre todos os caminhos de conclusão.
-- Um erro no consumo nunca pode impedir o fechamento do atendimento: vira um alerta no log do banco.

create function public.consume_package_on_complete()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_timezone text; -- fuso da empresa
  v_package_id uuid; -- pacote escolhido para consumir
begin
  -- Já tem pacote ligado: não consome de novo.
  if new.package_id is not null then
    return new;
  end if;

  begin
    select co.timezone into v_timezone from public.companies co where co.id = new.company_id;

    -- Escolhe e trava o pacote: vence primeiro, depois o mais antigo.
    select p.id into v_package_id
    from public.customer_packages p
    where p.company_id = new.company_id
      and p.customer_id = new.customer_id
      and p.service_id = new.service_id
      and p.used_sessions < p.total_sessions
      and (p.expires_at is null or p.expires_at >= (new.starts_at at time zone v_timezone)::date)
    order by p.expires_at asc nulls last, p.created_at
    limit 1
    for update;

    if found then
      update public.customer_packages set used_sessions = used_sessions + 1 where id = v_package_id;
      update public.appointments set package_id = v_package_id where id = new.id;
    end if;
  exception when others then
    raise warning 'consumo do pacote falhou: %', sqlerrm;
  end;

  return new;
end;
$$;

-- Só o gatilho executa esta função; ninguém a chama direto.
revoke execute on function public.consume_package_on_complete() from public, anon, authenticated;

-- Dispara só quando o status muda para concluído. Alterar outras colunas (como o package_id) não dispara de novo.
create trigger appointments_consume_package
  after update of status on public.appointments
  for each row
  when (old.status is distinct from 'completed' and new.status = 'completed')
  execute function public.consume_package_on_complete();
