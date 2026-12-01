// TESTE DOS ATENDIMENTOS RECORRENTES (CLIENTES FIXOS)
// O que faz: aplica as migrations até o cancelamento do ciclo e simula a equipe e usuários de fora da empresa.
// Checa: geração do ciclo semanal, quinzenal e a cada 28 dias, datas puladas por bloqueio, conflito e expediente,
// validações, permissões, escrita só por função e cancelamento do ciclo (só o que é futuro e ainda aberto).
// Para rodar: node supabase/tests/recorrencia.test.mjs
// Resultado esperado: todas as verificações PASS.

import { PGlite } from "@electric-sql/pglite"; // Postgres de teste, em memória
import { btree_gist } from "@electric-sql/pglite/contrib/btree_gist"; // extensão da regra de horário
import { readFileSync } from "node:fs"; // leitura dos arquivos SQL

// Migrations em ordem, até o cancelamento do ciclo.
const MIGRATIONS = [
  "../migrations/20261116000000_fundacao.sql",
  "../migrations/20261116000100_revoga_anon.sql",
  "../migrations/20261116000200_operacoes.sql",
  "../migrations/20261116000300_agendamento_publico.sql",
  "../migrations/20261116002600_recorrencia_de_atendimentos.sql",
  "../migrations/20261116002700_cancelar_ciclo.sql",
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

// Dono da empresa e um usuário de fora dela.
const OWNER = "11111111-1111-1111-1111-111111111111";
const STRANGER = "22222222-2222-2222-2222-222222222222";
await db.query("insert into auth.users (id, email) values ($1, 'dono@x.com'), ($2, 'fora@x.com')", [OWNER, STRANGER]);

// Roda SQL como anon (visitante) ou como um usuário logado (dono por padrão).
async function as(role, sql, params = [], sub = OWNER) {
  const claims = role === "anon" ? "{}" : JSON.stringify({ sub, role: "authenticated" });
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

// Empresa com um serviço de 60 minutos. Cada caso de teste usa um profissional e um cliente próprios,
// com expediente na segunda-feira das 08:00 às 12:00, para um caso nunca atrapalhar o outro.
const COMP = (await as("authenticated", "select public.create_company('Piscinas Azul', 'piscinas-azul') as id")).rows[0].id;
const SVC = (await as("authenticated", "insert into public.services (company_id, name, duration_minutes, price) values ($1,'Limpeza',60,120) returning id", [COMP])).rows[0].id;
let n = 0; // contador para nomes e telefones únicos
async function novoProfissional() {
  const emp = (await as("authenticated", "insert into public.employees (company_id, display_name) values ($1,$2) returning id", [COMP, `Técnico ${++n}`])).rows[0].id;
  await as("authenticated", "insert into public.employee_services (company_id, employee_id, service_id) values ($1,$2,$3)", [COMP, emp, SVC]);
  await as("authenticated", "insert into public.working_hours (company_id, employee_id, weekday, start_time, end_time) values ($1,$2,1,'08:00','12:00')", [COMP, emp]);
  return emp;
}
async function novoCliente() {
  const k = ++n;
  return (await db.query("insert into public.customers (company_id, name, phone) values ($1,$2,$3) returning id", [COMP, `Cliente ${k}`, `+55119000000${String(k).padStart(2, "0")}`])).rows[0].id;
}

// Primeira segunda-feira a partir de 14 dias à frente, como AAAA-MM-DD.
const d = new Date();
d.setUTCDate(d.getUTCDate() + 14);
while (d.getUTCDay() !== 1) d.setUTCDate(d.getUTCDate() + 1);
const MONDAY = d.toISOString().slice(0, 10);
const plus = (date, days) => {
  const x = new Date(`${date}T12:00:00Z`);
  x.setUTCDate(x.getUTCDate() + days);
  return x.toISOString().slice(0, 10);
};
const at = (date, hhmm) => `${date}T${hhmm}:00-03:00`;

const ciclo = (cust, emp, start, interval, count, sub = OWNER, svc = SVC) =>
  as("authenticated", "select public.app_create_recurring_appointments($1,$2,$3,$4,$5,$6) as r", [cust, svc, emp, start, interval, count], sub);
const doCiclo = async (id) => (await db.query("select starts_at, status from public.appointments where series_id = $1 order by starts_at", [id])).rows;
const horaLocal = async (id) =>
  (await db.query("select distinct to_char(starts_at at time zone 'America/Sao_Paulo', 'HH24:MI') as h from public.appointments where series_id = $1", [id])).rows.map((r) => r.h);

// --- Ciclo semanal ---
const empA = await novoProfissional();
const cliA = await novoCliente();
const semanal = await ciclo(cliA, empA, at(MONDAY, "10:00"), 7, 4);
const S1 = semanal.rows[0]?.r?.series_id;
check("ciclo semanal de 4 datas é criado", !semanal.error && semanal.rows[0].r.created.length === 4, semanal.error?.message);
check("nenhuma data é pulada quando tudo está livre", semanal.rows[0]?.r?.skipped.length === 0);
const lista = await doCiclo(S1);
check("os 4 atendimentos ficam ligados ao ciclo e confirmados", lista.length === 4 && lista.every((a) => a.status === "confirmed"));
const intervalos = lista.slice(1).map((a, i) => (new Date(a.starts_at) - new Date(lista[i].starts_at)) / 86400000);
check("as datas são 7 dias uma da outra", intervalos.every((x) => x === 7), intervalos.join(","));
check("o horário se mantém às 10:00 em todas as datas", JSON.stringify(await horaLocal(S1)) === JSON.stringify(["10:00"]), JSON.stringify(await horaLocal(S1)));
const serie = (await db.query("select interval_days, occurrences, employee_id from public.recurring_series where id = $1", [S1])).rows[0];
check("o ciclo guarda a frequência, a quantidade e o profissional", serie?.interval_days === 7 && serie?.occurrences === 4 && serie?.employee_id === empA);

// --- Quinzenal e a cada 28 dias ---
const empB = await novoProfissional();
const quinzenal = await ciclo(await novoCliente(), empB, at(MONDAY, "09:00"), 14, 3);
const lq = await doCiclo(quinzenal.rows[0]?.r?.series_id);
check("ciclo quinzenal tem datas 14 dias distantes", lq.length === 3 && (new Date(lq[1].starts_at) - new Date(lq[0].starts_at)) / 86400000 === 14);
const empC = await novoProfissional();
const mensal = await ciclo(await novoCliente(), empC, at(MONDAY, "09:00"), 28, 3);
const lm = await doCiclo(mensal.rows[0]?.r?.series_id);
check("ciclo a cada 28 dias tem datas 28 dias distantes", lm.length === 3 && (new Date(lm[2].starts_at) - new Date(lm[1].starts_at)) / 86400000 === 28);

// --- Datas puladas ---
// Bloqueio na segunda data.
const empD = await novoProfissional();
await db.query("insert into public.availability_exceptions (company_id, employee_id, starts_at, ends_at, reason) values ($1,$2,$3,$4,'feriado')", [COMP, empD, at(plus(MONDAY, 7), "00:00"), at(plus(MONDAY, 7), "23:59")]);
const comBloqueio = await ciclo(await novoCliente(), empD, at(MONDAY, "10:00"), 7, 3);
const rb = comBloqueio.rows[0]?.r;
check("data com bloqueio é pulada e as outras são criadas", rb?.created.length === 2 && rb?.skipped.length === 1, comBloqueio.error?.message);
check("o motivo da data pulada é 'bloqueio'", rb?.skipped[0]?.reason === "bloqueio", rb?.skipped[0]?.reason);

// Bloqueio da empresa toda (sem profissional) também vale. Fica numa semana distante (15 semanas à frente),
// porque vale para todos os profissionais e não pode atravessar os outros casos deste teste.
const empE = await novoProfissional();
const SEMANA_FERIADO = plus(MONDAY, 112);
await db.query("insert into public.availability_exceptions (company_id, starts_at, ends_at) values ($1,$2,$3)", [COMP, at(SEMANA_FERIADO, "00:00"), at(SEMANA_FERIADO, "23:59")]);
const comFeriado = await ciclo(await novoCliente(), empE, at(plus(MONDAY, 105), "10:00"), 7, 3); // datas: +105, +112 (feriado) e +119
check("bloqueio da empresa toda também pula a data", comFeriado.rows[0]?.r?.skipped[0]?.reason === "bloqueio" && comFeriado.rows[0].r.created.length === 2, comFeriado.error?.message);

// Horário já ocupado por outro atendimento do profissional.
const empF = await novoProfissional();
await db.query("insert into public.appointments (company_id, employee_id, service_id, customer_id, starts_at, ends_at, status) values ($1,$2,$3,$4,$5,$6,'confirmed')", [COMP, empF, SVC, await novoCliente(), at(plus(MONDAY, 14), "10:30"), at(plus(MONDAY, 14), "11:30")]);
const comConflito = await ciclo(await novoCliente(), empF, at(MONDAY, "10:00"), 7, 3);
check("data que sobrepõe outro atendimento é pulada como 'ocupado'", comConflito.rows[0]?.r?.skipped[0]?.reason === "ocupado" && comConflito.rows[0].r.created.length === 2, comConflito.error?.message);

// Atendimento cancelado do profissional não atrapalha.
const empG = await novoProfissional();
await db.query("insert into public.appointments (company_id, employee_id, service_id, customer_id, starts_at, ends_at, status) values ($1,$2,$3,$4,$5,$6,'cancelled')", [COMP, empG, SVC, await novoCliente(), at(MONDAY, "10:00"), at(MONDAY, "11:00")]);
const sobreCancelado = await ciclo(await novoCliente(), empG, at(MONDAY, "10:00"), 7, 2);
check("horário de um atendimento cancelado fica livre para o ciclo", sobreCancelado.rows[0]?.r?.created.length === 2 && sobreCancelado.rows[0].r.skipped.length === 0, sobreCancelado.error?.message);

// Fora do expediente: ninguém é criado e o ciclo não fica para trás.
const empH = await novoProfissional();
const antes = (await db.query("select count(*)::int as n from public.recurring_series")).rows[0].n;
const foraExp = await ciclo(await novoCliente(), empH, at(MONDAY, "11:30"), 7, 3); // termina 12:30, depois do expediente
check("sem nenhuma data possível, o ciclo é recusado", foraExp.error?.message === "nenhum horário disponível", foraExp.error?.message ?? "aceito (falha)");
check("o ciclo recusado não deixa registro nem atendimentos", (await db.query("select count(*)::int as n from public.recurring_series")).rows[0].n === antes);
const domingo = await ciclo(await novoCliente(), empH, at(plus(MONDAY, -1), "10:00"), 7, 2); // domingo não tem expediente
check("dia sem expediente é recusado", domingo.error?.message === "nenhum horário disponível", domingo.error?.message ?? "aceito (falha)");

// --- Validações ---
const recusa = async (nome, promessa, mensagem) => {
  const r = await promessa;
  check(nome, r.error?.message === mensagem, r.error?.message ?? "aceito (falha)");
};
const empV = await novoProfissional();
const cliV = await novoCliente();
await recusa("frequência fora de 7, 14 e 28 é recusada", ciclo(cliV, empV, at(MONDAY, "10:00"), 10, 3), "frequência inválida");
await recusa("uma única data é recusada", ciclo(cliV, empV, at(MONDAY, "10:00"), 7, 1), "número de ocorrências inválido");
await recusa("mais de 52 datas é recusado", ciclo(cliV, empV, at(MONDAY, "10:00"), 7, 53), "número de ocorrências inválido");
await recusa("primeira data no passado é recusada", ciclo(cliV, empV, "2020-01-06T10:00:00-03:00", 7, 3), "horário no passado");
await recusa("cliente inexistente é recusado", ciclo("99999999-9999-9999-9999-999999999999", empV, at(MONDAY, "10:00"), 7, 3), "cliente não encontrado");
await recusa("serviço inexistente é recusado", ciclo(cliV, empV, at(MONDAY, "10:00"), 7, 3, OWNER, "99999999-9999-9999-9999-999999999999"), "serviço inválido");
await recusa("profissional inexistente é recusado", ciclo(cliV, "99999999-9999-9999-9999-999999999999", at(MONDAY, "10:00"), 7, 3), "profissional não atende este serviço");
await recusa("usuário de outra empresa não cria ciclo", ciclo(cliV, empV, at(MONDAY, "10:00"), 7, 3, STRANGER), "sem permissão");
const visitante = await as("anon", "select public.app_create_recurring_appointments($1,$2,$3,$4,7,3) as r", [cliV, SVC, empV, at(MONDAY, "10:00")]);
check("visitante não executa a função", visitante.error !== null, visitante.error?.message ?? "executou (falha)");

// --- Escrita direta e privacidade ---
const insDireto = await as("authenticated", "insert into public.recurring_series (company_id, customer_id, service_id, employee_id, interval_days, occurrences, first_starts_at) values ($1,$2,$3,$4,7,3,now())", [COMP, cliV, SVC, empV]);
check("equipe não grava ciclo direto na tabela", insDireto.error !== null, insDireto.error?.message ?? "gravou (falha)");
const foraLe = await as("authenticated", "select id from public.recurring_series", [], STRANGER);
check("usuário de outra empresa não vê ciclos", foraLe.rows.length === 0, `n=${foraLe.rows.length}`);
const donoLe = await as("authenticated", "select id from public.recurring_series");
check("a equipe da empresa vê os ciclos", donoLe.rows.length >= 6, `n=${donoLe.rows.length}`);

// --- Cancelar o ciclo ---
// Prepara: o 1º atendimento do ciclo semanal vira concluído e entra um atendimento passado ainda aberto.
await db.query("update public.appointments set status = 'completed' where id = (select id from public.appointments where series_id = $1 order by starts_at limit 1)", [S1]);
await db.query("insert into public.appointments (company_id, employee_id, service_id, customer_id, starts_at, ends_at, status, series_id) values ($1,$2,$3,$4,now() - interval '3 days', now() - interval '3 days' + interval '1 hour','confirmed',$5)", [COMP, empA, SVC, cliA, S1]);
await recusa("usuário de outra empresa não cancela o ciclo", as("authenticated", "select public.app_cancel_recurring_series($1) as r", [S1], STRANGER), "sem permissão");
await recusa("ciclo inexistente é recusado", as("authenticated", "select public.app_cancel_recurring_series($1) as r", ["99999999-9999-9999-9999-999999999999"]), "ciclo não encontrado");
const visitanteCancela = await as("anon", "select public.app_cancel_recurring_series($1) as r", [S1]);
check("visitante não cancela ciclo", visitanteCancela.error !== null, visitanteCancela.error?.message ?? "cancelou (falha)");

const cancela = await as("authenticated", "select public.app_cancel_recurring_series($1) as r", [S1]);
check("cancelar o ciclo cancela os 3 atendimentos futuros abertos", !cancela.error && cancela.rows[0]?.r?.cancelled === 3, cancela.error?.message ?? `n=${cancela.rows[0]?.r?.cancelled}`);
const depois = (await db.query("select status, count(*)::int as n from public.appointments where series_id = $1 group by status order by status", [S1])).rows;
const porStatus = Object.fromEntries(depois.map((r) => [r.status, r.n]));
check("o concluído e o passado continuam como estavam", porStatus.completed === 1 && porStatus.confirmed === 1 && porStatus.cancelled === 3, JSON.stringify(porStatus));
const denovo = await as("authenticated", "select public.app_cancel_recurring_series($1) as r", [S1]);
check("cancelar de novo não encontra mais nada para cancelar", denovo.rows[0]?.r?.cancelled === 0, `n=${denovo.rows[0]?.r?.cancelled}`);

// Depois de cancelado, os horários ficam livres e o mesmo ciclo pode ser criado de novo.
const refeito = await ciclo(cliA, empA, at(plus(MONDAY, 7), "10:00"), 7, 3);
check("depois de cancelar, o mesmo horário pode ser reservado de novo", !refeito.error && refeito.rows[0]?.r?.created.length === 3 && refeito.rows[0].r.skipped.length === 0, refeito.error?.message);

// Resumo final.
const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} verificações passaram`);
process.exit(failed ? 1 : 0);
