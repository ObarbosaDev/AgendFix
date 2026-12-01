-- AVISO DA FILA DE ESPERA NO CANCELAMENTO
-- Objetivo: quando um atendimento futuro é cancelado e o horário fica livre, quem espera por aquele dia
-- é avisado. O aviso entra na fila de notificações (o envio depende de um provedor, ainda não contratado).
-- Regras: avisa só quem está aguardando o mesmo dia e consegue de fato agendar o serviço no horário que vagou;
-- no máximo 3 pessoas por cancelamento, a mais antiga primeiro; cada pessoa é avisada uma vez.
-- Como é um gatilho na mudança de status, cobre todos os caminhos de cancelamento (cliente, equipe e anonimização).
-- Um erro no aviso nunca pode impedir o cancelamento: ele vira um alerta no log do banco.

create function public.notify_waitlist_on_cancel()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_company public.companies; -- empresa do atendimento cancelado
  v_date date; -- dia do horário que vagou, no fuso da empresa
  v_entry public.waitlist_entries; -- pessoa da fila que vai ser avisada
begin
  -- Horário que já passou não ajuda ninguém.
  if new.starts_at <= now() then
    return new;
  end if;

  select * into v_company from public.companies where id = new.company_id;
  -- Sem página pública ativa ninguém consegue agendar, então não há o que avisar.
  if not found or not v_company.public_enabled then
    return new;
  end if;

  v_date := (new.starts_at at time zone v_company.timezone)::date;

  begin
    for v_entry in
      select w.*
      from public.waitlist_entries w
      where w.company_id = new.company_id
        and w.status = 'waiting'
        and w.wanted_date = v_date
        and (w.employee_id is null or w.employee_id = new.employee_id)
        -- Só avisa se o serviço dessa pessoa realmente cabe agora (duração, expediente e bloqueios).
        and exists (select 1 from public.public_available_slots(v_company.slug, w.service_id, v_date, w.employee_id))
      order by w.created_at
      limit 3
      for update of w
    loop
      update public.waitlist_entries set status = 'notified', notified_at = now() where id = v_entry.id;

      insert into public.notifications (company_id, channel, recipient, event_type, payload)
      values (
        new.company_id, 'whatsapp', v_entry.phone, 'waitlist_slot_open',
        json_build_object('entry_id', v_entry.id, 'wanted_date', v_date, 'service_id', v_entry.service_id, 'slug', v_company.slug)
      );

      if v_entry.email is not null then
        insert into public.notifications (company_id, channel, recipient, event_type, payload)
        values (
          new.company_id, 'email', v_entry.email, 'waitlist_slot_open',
          json_build_object('entry_id', v_entry.id, 'wanted_date', v_date, 'service_id', v_entry.service_id, 'slug', v_company.slug)
        );
      end if;
    end loop;
  exception when others then
    raise warning 'aviso da fila de espera falhou: %', sqlerrm;
  end;

  return new;
end;
$$;

-- Só o gatilho executa esta função; ninguém a chama direto.
revoke execute on function public.notify_waitlist_on_cancel() from public, anon, authenticated;

create trigger appointments_notify_waitlist
  after update of status on public.appointments
  for each row
  when (old.status is distinct from 'cancelled' and new.status = 'cancelled')
  execute function public.notify_waitlist_on_cancel();
