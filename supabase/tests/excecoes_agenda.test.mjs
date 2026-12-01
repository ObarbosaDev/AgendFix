// TESTE DAS EXCEÇÕES DE AGENDA (folga, feriado, férias)
// O que faz: aplica as migrations até o agendamento público e cria bloqueios como dono da empresa.
// Checa: o bloqueio tira horários da lista pública, impede agendar dentro dele, vale para um profissional
// ou para a empresa toda, e libera os horários de novo quando é removido.
// Para rodar: node supabase/tests/excecoes_agenda.test.mjs
// Resultado esperado: todas as verificações PASS.

import { PGlite } from "@electric-sql/pglite"; // Postgres de teste, em memória
import { btree_gist } from "@electric-sql/pglite/contrib/btree_gist"; // extensão da regra de horário
import { readFileSync } from "node:fs"; // leitura dos arquivos SQL

// Migrations em ordem, até o agendamento público.
const MIGRATIONS = [
  "../migrations/20261116000000_fundacao.sql",
  "../migrations/20261116000100_revoga_anon.sql",
  "../migrations/20261116000200_operacoes.sql",
  "../migrations/20261116000300_agendamento_publico.sql",
  "../migrations/20261116002000_bloqueio_de_agenda.sql",
].map((p) => readFileSync(new URL(p, import.meta.url), "utf8"));

const db = new PGlite({ extensions: { btree_gist } }); // banco de teste novo
const results = []; // resultado de cada verificação
// Registra e imprime uma verificação.
const check = (name, ok, detail = "") => {
  results.push({ name, ok });
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? "  -> " + detail : ""}`);
};

// Stub do Supabase, com papel anon (visitante) e authenticated.
await db.exec(`
  create role anon nologin;
  create role authenticated nologin;
  create schema auth;
  create table auth.users (id uuid primary key, email text, raw_user_meta_data jsonb default '{}'::jsonb);
  create function auth.jwt() returns jsonb language sql stable as $$
    select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb
  $$;
  create function auth.uid() returns uuid language sql stable as $$
    select nullif(auth.jwt() ->> 'sub', '')::uuid
  $$;
  grant usage on schema auth to anon, authenticated;
  grant execute on all functions in schema auth to anon, authenticated;
  grant usage on schema public to anon, authenticated;
  alter default privileges in schema public grant select, insert, update, delete on tables to authenticated;
  alter default privileges in schema public grant execute on functions to authenticated, anon;
`);
for (const sql of MIGRATIONS) await db.exec(sql);

// Dono da empresa, usado para montar os dados base e criar os bloqueios.
const OWNER = "11111111-1111-1111-1111-111111111111";
await db.query("insert into auth.users (id, email) values ($1, 'dono@x.com')", [OWNER]);

// Roda SQL como anon (visitante) ou como o dono.
async function as(role, sql, params = []) {
  const claims = role === "anon" ? "{}" : JSON.stringify({ sub: OWNER, email: "dono@x.com", role: "authenticated" });
  await db.exec("begin");
  try {
    await db.exec(`set local role ${role}; select set_config('request.jwt.claims', '${claims}', true);`);
    const res = await db.query(sql, params);
    await db.exec("commit");
    return { rows: res.rows, error: null };
  } catch (e) {
    await db.exec("rollback");
    return { rows: [], error: e };
  }
}

// Empresa com um serviço, dois profissionais e expediente de segunda, 09h às 12h (horário de São Paulo).
const COMP = (await as("authenticated", "select public.create_company('Barbearia Central', 'barbearia-central') as id")).rows[0].id;
const SVC = (await as("authenticated", "insert into public.services (company_id, name, duration_minutes, price) values ($1,'Corte',30,45) returning id", [COMP])).rows[0].id;
const EMP_A = (await as("authenticated", "insert into public.employees (company_id, display_name) values ($1,'João') returning id", [COMP])).rows[0].id;
const EMP_B = (await as("authenticated", "insert into public.employees (company_id, display_name) values ($1,'Pedro') returning id", [COMP])).rows[0].id;
for (const emp of [EMP_A, EMP_B]) {
  await as("authenticated", "insert into public.employee_services (company_id, employee_id, service_id) values ($1,$2,$3)", [COMP, emp, SVC]);
  await as("authenticated", "insert into public.working_hours (company_id, employee_id, weekday, start_time, end_time) values ($1,$2,1,'09:00','12:00')", [COMP, emp]);
}

// Data de teste: a próxima segunda-feira, a partir de 14 dias à frente (sempre no futuro).
const d = new Date();
d.setDate(d.getDate() + 14);
while (d.getDay() !== 1) d.setDate(d.getDate() + 1);
const DATE = d.toISOString().slice(0, 10);
// Monta um horário de São Paulo para a data de teste, ex.: "2026-12-07T10:00:00-03:00".
const at = (hhmm) => `${DATE}T${hhmm}:00-03:00`;

// Conta os horários livres de um profissional na data de teste.
async function livres(empId) {
  const r = await as("anon", "select count(*)::int as n from public.public_available_slots('barbearia-central', $1, $2, $3)", [SVC, DATE, empId]);
  return r.rows[0]?.n;
}

// Sem bloqueio: 09:00 até 11:30 em blocos de 30 minutos são 6 horários por profissional.
check("sem bloqueio, o profissional tem 6 horários livres", (await livres(EMP_A)) === 6, `n=${await livres(EMP_A)}`);

// --- Bloqueio de um profissional ---
// Dono bloqueia o João das 10h às 11h (2 horários de 30 minutos).
const block = await as("authenticated", "insert into public.availability_exceptions (company_id, employee_id, starts_at, ends_at, reason) values ($1,$2,$3,$4,'consulta médica') returning id", [COMP, EMP_A, at("10:00"), at("11:00")]);
check("dono cria bloqueio de um profissional", !block.error && !!block.rows[0]?.id, block.error?.message);
const BLOCK_ID = block.rows[0]?.id;

check("bloqueio tira 2 horários do profissional (sobram 4)", (await livres(EMP_A)) === 4, `n=${await livres(EMP_A)}`);
check("bloqueio de um profissional não afeta o outro (6)", (await livres(EMP_B)) === 6, `n=${await livres(EMP_B)}`);

// Agendar dentro do bloqueio é recusado; fora dele é aceito.
const dentro = await as("anon", "select public.public_create_booking('barbearia-central', $1, $2, $3, 'Maria Silva', '(11) 98888-7777') as r", [SVC, EMP_A, at("10:30")]);
check("agendar dentro do bloqueio é recusado", dentro.error !== null, dentro.error?.message ?? "aceito (falha)");
const fora = await as("anon", "select public.public_create_booking('barbearia-central', $1, $2, $3, 'Maria Silva', '(11) 98888-7777') as r", [SVC, EMP_A, at("09:00")]);
check("agendar fora do bloqueio é aceito", !fora.error && !!fora.rows[0]?.r?.token, fora.error?.message);

// O horário que termina exatamente quando o bloqueio começa continua livre (09:30 até 10:00).
check("horário que encosta no início do bloqueio continua livre", (await livres(EMP_A)) === 3, `n=${await livres(EMP_A)}`);

// --- Remoção do bloqueio ---
const del = await as("authenticated", "delete from public.availability_exceptions where id = $1 returning id", [BLOCK_ID]);
check("dono remove o bloqueio", !del.error && del.rows.length === 1, del.error?.message);
check("sem o bloqueio, os horários voltam (5, pois 09:00 está agendado)", (await livres(EMP_A)) === 5, `n=${await livres(EMP_A)}`);

// --- Bloqueio da empresa toda ---
// Sem profissional informado, o bloqueio vale para todos (ex.: feriado).
const feriado = await as("authenticated", "insert into public.availability_exceptions (company_id, employee_id, starts_at, ends_at, reason) values ($1,null,$2,$3,'feriado') returning id", [COMP, at("00:00"), at("23:59")]);
check("dono cria bloqueio da empresa toda", !feriado.error, feriado.error?.message);
check("feriado zera os horários do João", (await livres(EMP_A)) === 0, `n=${await livres(EMP_A)}`);
check("feriado zera os horários do Pedro", (await livres(EMP_B)) === 0, `n=${await livres(EMP_B)}`);

// --- Validação do banco ---
const invertido = await as("authenticated", "insert into public.availability_exceptions (company_id, starts_at, ends_at) values ($1,$2,$3)", [COMP, at("11:00"), at("10:00")]);
check("bloqueio com fim antes do início é recusado", invertido.error !== null, invertido.error?.message ?? "aceito (falha)");

// --- Função app_create_availability_exception ---
// Usa a segunda-feira seguinte, que ainda não tem bloqueio nenhum.
const d2 = new Date(`${DATE}T12:00:00`);
d2.setDate(d2.getDate() + 7);
const DATE2 = d2.toISOString().slice(0, 10);
const at2 = (hhmm) => `${DATE2}T${hhmm}:00-03:00`;
const criar = (emp, from, to, reason = null) =>
  as("authenticated", "select public.app_create_availability_exception($1,$2,$3,$4,$5) as r", [COMP, emp, from, to, reason]);

// Quem não é da empresa e o visitante não conseguem criar bloqueio.
const STRANGER = "22222222-2222-2222-2222-222222222222";
await db.query("insert into auth.users (id, email) values ($1, 'fora@x.com')", [STRANGER]);
await db.exec("begin");
await db.exec(`set local role authenticated; select set_config('request.jwt.claims', '${JSON.stringify({ sub: STRANGER, role: "authenticated" })}', true);`);
const deFora = await db
  .query("select public.app_create_availability_exception($1,null,$2,$3,'x') as r", [COMP, at2("09:00"), at2("10:00")])
  .then((r) => ({ error: null, r }), (error) => ({ error }));
await db.exec("rollback");
check("usuário de outra empresa não cria bloqueio pela função", deFora.error !== null, deFora.error?.message ?? "criou (falha)");
const visitante = await as("anon", "select public.app_create_availability_exception($1,null,$2,$3,'x') as r", [COMP, at2("09:00"), at2("10:00")]);
check("visitante não executa a função", visitante.error !== null, visitante.error?.message ?? "executou (falha)");

// Validações de entrada.
const invertida = await criar(EMP_A, at2("11:00"), at2("10:00"));
check("período com fim antes do início é recusado", invertida.error?.message === "período inválido", invertida.error?.message);
const igual = await criar(EMP_A, at2("10:00"), at2("10:00"));
check("período de duração zero é recusado", igual.error?.message === "período inválido", igual.error?.message);
const longo = await criar(EMP_A, at2("10:00"), at2("11:00"), "x".repeat(121));
check("motivo com mais de 120 caracteres é recusado", longo.error?.message === "motivo muito longo", longo.error?.message);
const alheio = await criar("33333333-3333-3333-3333-333333333333", at2("10:00"), at2("11:00"));
check("profissional que não é da empresa é recusado", alheio.error?.message === "profissional inválido", alheio.error?.message);

// Motivo só com espaços vira vazio.
const semMotivo = await criar(EMP_A, at2("11:30"), at2("12:00"), "   ");
const salvo = await db.query("select reason from public.availability_exceptions where id = $1", [semMotivo.rows[0]?.r?.id]);
check("motivo só com espaços é gravado como vazio", !semMotivo.error && salvo.rows[0]?.reason === null, semMotivo.error?.message);

// Atendimentos já marcados: João às 09:00 e às 10:00, Pedro às 10:00.
const marca = (emp, hhmm) =>
  as("anon", "select public.public_create_booking('barbearia-central', $1, $2, $3, 'Cliente Teste', '(11) 97777-6666') as r", [SVC, emp, at2(hhmm)]);
await marca(EMP_A, "09:00");
await marca(EMP_A, "10:00");
await marca(EMP_B, "10:00");

// Bloqueio do João das 09:30 às 10:30 atravessa só o das 10:00 (o das 09:00 termina às 09:30).
const bloqJoao = await criar(EMP_A, at2("09:30"), at2("10:30"), "dentista");
check("bloqueio devolve só o atendimento atravessado", !bloqJoao.error && bloqJoao.rows[0].r.conflicts.length === 1, bloqJoao.error?.message ?? `n=${bloqJoao.rows[0]?.r?.conflicts?.length}`);
check("atendimento que termina quando o bloqueio começa não conta", bloqJoao.rows[0]?.r?.conflicts?.[0]?.employee_id === EMP_A);

// O bloqueio não cancela nada: os atendimentos continuam ativos.
const ativos = await db.query("select count(*)::int as n from public.appointments where status <> 'cancelled' and starts_at::date = $1::date", [DATE2]);
check("o bloqueio não cancela atendimentos sozinho (3 seguem ativos)", ativos.rows[0].n === 3, `n=${ativos.rows[0].n}`);

// Bloqueio da empresa toda das 09:30 às 10:30 atravessa o do João e o do Pedro às 10:00.
const bloqTodos = await criar(null, at2("09:30"), at2("10:30"), "reunião");
check("bloqueio da empresa toda devolve atendimentos de todos os profissionais", !bloqTodos.error && bloqTodos.rows[0].r.conflicts.length === 2, bloqTodos.error?.message ?? `n=${bloqTodos.rows[0]?.r?.conflicts?.length}`);

// Atendimento cancelado não conta como atingido.
// Cancela o atendimento do João às 10:00 direto no banco e cria um bloqueio sobre o horário dele.
await db.query("update public.appointments set status = 'cancelled' where employee_id = $1 and starts_at = $2", [EMP_A, at2("10:00")]);
const semAtingidos = await criar(EMP_A, at2("10:00"), at2("10:30"));
check("atendimento cancelado não aparece como atingido", !semAtingidos.error && semAtingidos.rows[0].r.conflicts.length === 0, semAtingidos.error?.message ?? `n=${semAtingidos.rows[0]?.r?.conflicts?.length}`);

// Resumo final.
const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} verificações passaram`);
process.exit(failed ? 1 : 0);
