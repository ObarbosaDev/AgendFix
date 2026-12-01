-- ENTRAR E SAIR DA FILA DE ESPERA (SEM LOGIN)
-- Objetivo: o visitante entra na fila de um dia lotado e pode sair dela pelo token, sem criar conta.
-- Regras: só entra quando o dia está de fato sem horário livre (senão é só agendar); o dia precisa estar entre
-- hoje e 60 dias à frente; no máximo 3 filas ativas por telefone e 60 entradas por empresa por hora.
-- O token é devolvido uma vez; o banco guarda só o hash, como nos agendamentos.

-- Entrada: endereço da empresa, serviço, profissional (null = qualquer), dia, nome, telefone e e-mail opcional.
-- Saída: JSON com o token para sair da fila e o dia desejado.
create function public.public_join_waitlist(
  p_slug text,
  p_service_id uuid,
  p_employee_id uuid,
  p_date date,
  p_name text,
  p_phone text,
  p_email text default null
)
returns json
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_company public.companies; -- empresa
  v_phone text := regexp_replace(coalesce(p_phone, ''), '\D', '', 'g'); -- telefone só com dígitos
  v_email text := lower(nullif(btrim(coalesce(p_email, '')), '')); -- e-mail limpo; vazio vira null
  v_today date; -- hoje no fuso da empresa
  v_token text := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''); -- token para sair da fila
begin
  select * into v_company from public.companies where slug = p_slug and public_enabled;
  if not found then
    raise exception 'empresa não encontrada' using errcode = 'P0002';
  end if;

  if char_length(btrim(coalesce(p_name, ''))) < 2 then
    raise exception 'nome inválido' using errcode = '22023';
  end if;

  -- Mesma normalização do agendamento: aceita DDD + número e acrescenta o 55 do Brasil.
  if char_length(v_phone) between 10 and 11 then
    v_phone := '55' || v_phone;
  end if;
  if char_length(v_phone) not between 12 and 13 then
    raise exception 'telefone inválido' using errcode = '22023';
  end if;
  v_phone := '+' || v_phone;

  if v_email is not null and (char_length(v_email) > 254 or v_email !~ '^[^@\s]+@[^@\s]+$') then
    raise exception 'e-mail inválido' using errcode = '22023';
  end if;

  v_today := (now() at time zone v_company.timezone)::date;
  if p_date is null or p_date < v_today or p_date > v_today + 60 then
    raise exception 'data inválida' using errcode = '22023';
  end if;

  perform 1 from public.services sv where sv.id = p_service_id and sv.company_id = v_company.id and sv.active;
  if not found then
    raise exception 'serviço inválido' using errcode = 'P0002';
  end if;

  if p_employee_id is not null then
    perform 1
    from public.employees e
    join public.employee_services es on es.employee_id = e.id and es.service_id = p_service_id
    where e.id = p_employee_id and e.company_id = v_company.id and e.active;
    if not found then
      raise exception 'profissional não atende este serviço' using errcode = 'P0002';
    end if;
  end if;

  -- Fila é para dia lotado. Se ainda há horário, o cliente deve agendar.
  perform 1 from public.public_available_slots(p_slug, p_service_id, p_date, p_employee_id);
  if found then
    raise exception 'há horários livres neste dia' using errcode = 'P0001';
  end if;

  -- Limites contra abuso: filas ativas por telefone e entradas novas por empresa.
  if (select count(*) from public.waitlist_entries w
      where w.company_id = v_company.id and w.phone = v_phone and w.status = 'waiting') >= 3 then
    raise exception 'você já está em 3 filas. Saia de uma antes de entrar em outra' using errcode = 'P0001';
  end if;
  if (select count(*) from public.waitlist_entries w
      where w.company_id = v_company.id and w.created_at > now() - interval '1 hour') >= 60 then
    raise exception 'muitas tentativas nesta empresa. Tente em alguns minutos' using errcode = 'P0001';
  end if;

  begin
    insert into public.waitlist_entries (company_id, service_id, employee_id, wanted_date, customer_name, phone, email, token_hash)
    values (
      v_company.id, p_service_id, p_employee_id, p_date, btrim(p_name), v_phone, v_email,
      encode(sha256(convert_to(v_token, 'UTF8')), 'hex')
    );
  exception when unique_violation then
    raise exception 'você já está na fila para este dia' using errcode = 'P0001';
  end;

  return json_build_object('token', v_token, 'wanted_date', p_date);
end;
$$;

-- Entrada: token recebido ao entrar na fila.
-- Saída: JSON com status "left". Token desconhecido é recusado.
create function public.public_leave_waitlist(p_token text)
returns json
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.waitlist_entries
  where token_hash = encode(sha256(convert_to(coalesce(p_token, ''), 'UTF8')), 'hex');
  if not found then
    raise exception 'inscrição não encontrada' using errcode = 'P0002';
  end if;
  return json_build_object('status', 'left');
end;
$$;

-- Permissões: visitante e usuário logado executam; ninguém mais.
revoke execute on function public.public_join_waitlist(text, uuid, uuid, date, text, text, text) from public, anon, authenticated;
grant execute on function public.public_join_waitlist(text, uuid, uuid, date, text, text, text) to anon, authenticated;
revoke execute on function public.public_leave_waitlist(text) from public, anon, authenticated;
grant execute on function public.public_leave_waitlist(text) to anon, authenticated;
