// TESTE DA FILA DE ESPERA
// O que faz: aplica as migrations até a fila de espera e simula visitantes (papel anon) e a equipe.
// Checa: entrar só em dia lotado, recusas de dados inválidos, limites, sair pelo token, privacidade da tabela
// e o aviso automático quando um atendimento é cancelado (quem é avisado, quantos e em que ordem).
// Para rodar: node supabase/tests/fila_de_espera.test.mjs
// Resultado esperado: todas as verificações PASS.

import { PGlite } from "@electric-sql/pglite"; // Postgres de teste, em memória
import { btree_gist } from "@electric-sql/pglite/contrib/btree_gist"; // extensão da regra de horário
import { readFileSync } from "node:fs"; // leitura dos arquivos SQL

// Migrations em ordem, até o aviso da fila no cancelamento.
const MIGRATIONS = [
  "../migrations/20261116000000_fundacao.sql",
  "../migrations/20261116000100_revoga_anon.sql",
  "../migrations/20261116000200_operacoes.sql",
  "../migrations/20261116000300_agendamento_publico.sql",
  "../migrations/20261116002100_fila_de_espera.sql",
  "../migrations/20261116002200_entrar_e_sair_da_fila.sql",
  "../migrations/20261116002300_aviso_da_fila_no_cancelamento.sql",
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

// Empresa com um serviço e dois profissionais. O João atende na segunda das 09:00 às 10:00 (2 horários);
// o Pedro só das 09:00 às 09:30 (1 horário).
const COMP = (await as("authenticated", "select public.create_company('Barbearia Central', 'barbearia-central') as id")).rows[0].id;
const SVC = (await as("authenticated", "insert into public.services (company_id, name, duration_minutes, price) values ($1,'Corte',30,45) returning id", [COMP])).rows[0].id;
const JOAO = (await as("authenticated", "insert into public.employees (company_id, display_name) values ($1,'João') returning id", [COMP])).rows[0].id;
const PEDRO = (await as("authenticated", "insert into public.employees (company_id, display_name) values ($1,'Pedro') returning id", [COMP])).rows[0].id;
for (const emp of [JOAO, PEDRO]) {
  await as("authenticated", "insert into public.employee_services (company_id, employee_id, service_id) values ($1,$2,$3)", [COMP, emp, SVC]);
}
await as("authenticated", "insert into public.working_hours (company_id, employee_id, weekday, start_time, end_time) values ($1,$2,1,'09:00','10:00')", [COMP, JOAO]);
await as("authenticated", "insert into public.working_hours (company_id, employee_id, weekday, start_time, end_time) values ($1,$2,1,'09:00','09:30')", [COMP, PEDRO]);

// Data de teste: a próxima segunda-feira, a partir de 14 dias à frente (sempre no futuro).
const d = new Date();
d.setDate(d.getDate() + 14);
while (d.getDay() !== 1) d.setDate(d.getDate() + 1);
const DATE = d.toISOString().slice(0, 10);
// Soma dias a uma data AAAA-MM-DD, sem depender do fuso da máquina.
const plus = (date, n) => {
  const x = new Date(`${date}T12:00:00Z`);
  x.setUTCDate(x.getUTCDate() + n);
  return x.toISOString().slice(0, 10);
};
const at = (hhmm) => `${DATE}T${hhmm}:00-03:00`;

// Atalhos para as funções públicas.
const entrar = (emp, date, name, phone, email = null, svc = SVC) =>
  as("anon", "select public.public_join_waitlist('barbearia-central', $1, $2, $3, $4, $5, $6) as r", [svc, emp, date, name, phone, email]);
const agendar = (emp, hhmm, name, phone) =>
  as("anon", "select public.public_create_booking('barbearia-central', $1, $2, $3, $4, $5) as r", [SVC, emp, at(hhmm), name, phone]);
const naFila = async () => (await db.query("select count(*)::int as n from public.waitlist_entries")).rows[0].n;
const avisos = async (extra = "") => (await db.query(`select count(*)::int as n from public.notifications where event_type = 'waitlist_slot_open' ${extra}`)).rows[0].n;
const situacao = async (name) => (await db.query("select status from public.waitlist_entries where customer_name = $1", [name])).rows[0]?.status;

// --- Entrar só em dia lotado ---
const cedo = await entrar(null, DATE, "Ana Souza", "(11) 91111-0001");
check("com horário livre, a fila é recusada", cedo.error?.message === "há horários livres neste dia", cedo.error?.message ?? "aceito (falha)");

// Lota o dia: João com 2 horários e Pedro com 1.
const t1 = await agendar(JOAO, "09:00", "Cliente Um", "11970000001");
const t2 = await agendar(JOAO, "09:30", "Cliente Dois", "11970000002");
const t3 = await agendar(PEDRO, "09:00", "Cliente Três", "11970000003");
check("o dia lotou (3 agendamentos feitos)", !t1.error && !t2.error && !t3.error, t1.error?.message ?? t2.error?.message ?? t3.error?.message);

// --- Recusas de dados inválidos ---
const recusa = async (nome, promessa, mensagem) => {
  const r = await promessa;
  check(nome, r.error?.message === mensagem, r.error?.message ?? "aceito (falha)");
};
await recusa("telefone inválido é recusado", entrar(null, DATE, "Ana Souza", "123"), "telefone inválido");
await recusa("nome curto é recusado", entrar(null, DATE, "A", "(11) 91111-0001"), "nome inválido");
await recusa("e-mail inválido é recusado", entrar(null, DATE, "Ana Souza", "(11) 91111-0001", "sem-arroba"), "e-mail inválido");
await recusa("dia passado é recusado", entrar(null, "2020-01-06", "Ana Souza", "(11) 91111-0001"), "data inválida");
await recusa("dia além de 60 dias é recusado", entrar(null, plus(DATE, 90), "Ana Souza", "(11) 91111-0001"), "data inválida");
await recusa("serviço de outra empresa é recusado", entrar(null, DATE, "Ana Souza", "(11) 91111-0001", null, "99999999-9999-9999-9999-999999999999"), "serviço inválido");
await recusa("profissional inexistente é recusado", entrar("99999999-9999-9999-9999-999999999999", DATE, "Ana Souza", "(11) 91111-0001"), "profissional não atende este serviço");
check("nada foi gravado pelas recusas", (await naFila()) === 0, `n=${await naFila()}`);

// --- Entrar na fila ---
const ana = await entrar(null, DATE, "Ana Souza", "(11) 91111-0001", "ANA@x.com");
check("visitante entra na fila de um dia lotado", !ana.error && !!ana.rows[0]?.r?.token, ana.error?.message);
const gravada = (await db.query("select phone, email, status from public.waitlist_entries where customer_name = 'Ana Souza'")).rows[0];
check("telefone e e-mail são normalizados", gravada?.phone === "+5511911110001" && gravada?.email === "ana@x.com", JSON.stringify(gravada));
const hash = (await db.query("select count(*)::int as n from public.waitlist_entries where token_hash = $1", [ana.rows[0]?.r?.token])).rows[0].n;
check("o banco guarda o hash, não o token", hash === 0);

await recusa("telefone repetido no mesmo dia e serviço é recusado", entrar(null, DATE, "Ana Souza", "11911110001"), "você já está na fila para este dia");

// Limite de 3 filas ativas por telefone (dias sem expediente também contam como lotados).
await entrar(null, plus(DATE, 1), "Ana Souza", "11911110001");
await entrar(null, plus(DATE, 2), "Ana Souza", "11911110001");
await recusa("quarta fila do mesmo telefone é recusada", entrar(null, plus(DATE, 3), "Ana Souza", "11911110001"), "você já está em 3 filas. Saia de uma antes de entrar em outra");

// --- Sair da fila ---
const sair = await as("anon", "select public.public_leave_waitlist($1) as r", [ana.rows[0]?.r?.token]);
check("visitante sai da fila pelo token", !sair.error && sair.rows[0]?.r?.status === "left", sair.error?.message);
const sairDeNovo = await as("anon", "select public.public_leave_waitlist($1) as r", [ana.rows[0]?.r?.token]);
check("sair duas vezes é recusado", sairDeNovo.error?.message === "inscrição não encontrada", sairDeNovo.error?.message);
const sairInvalido = await as("anon", "select public.public_leave_waitlist('token-que-nao-existe') as r");
check("token desconhecido é recusado", sairInvalido.error?.message === "inscrição não encontrada", sairInvalido.error?.message);

// Limpa as filas dos outros dias para o resto dos testes.
await db.query("delete from public.waitlist_entries");

// --- Privacidade ---
const entrada = await entrar(null, DATE, "Ana Souza", "(11) 91111-0001", "ana@x.com");
const visitanteLe = await as("anon", "select * from public.waitlist_entries");
check("visitante não lê a tabela direto", visitanteLe.error !== null, visitanteLe.error?.message ?? "leu (falha)");
const visitanteGrava = await as("anon", "insert into public.waitlist_entries (company_id, service_id, wanted_date, customer_name, phone, token_hash) values ($1,$2,$3,'X Y','+5511999999999','h')", [COMP, SVC, DATE]);
check("visitante não grava direto na tabela", visitanteGrava.error !== null, visitanteGrava.error?.message ?? "gravou (falha)");
const donoLe = await as("authenticated", "select customer_name from public.waitlist_entries");
check("dono da empresa lê a fila", donoLe.rows.length === 1 && donoLe.rows[0].customer_name === "Ana Souza", donoLe.error?.message);
const foraLe = await as("authenticated", "select * from public.waitlist_entries", [], STRANGER);
check("usuário de outra empresa não vê a fila", foraLe.rows.length === 0, `n=${foraLe.rows.length}`);
const donoEdita = await as("authenticated", "update public.waitlist_entries set status = 'notified', notified_at = now()");
check("equipe não altera a fila direto", donoEdita.error !== null, donoEdita.error?.message ?? "alterou (falha)");
const foraRemove = await as("authenticated", "delete from public.waitlist_entries returning id", [], STRANGER);
check("usuário de outra empresa não remove da fila", foraRemove.rows.length === 0, `n=${foraRemove.rows.length}`);

// --- Aviso no cancelamento ---
// Fila do dia: Ana (a mais antiga) e mais quatro pessoas, todas sem preferência de profissional.
await entrar(null, DATE, "Bia Lima", "(11) 92222-0002");
await entrar(null, DATE, "Caio Reis", "(11) 93333-0003", "caio@x.com");
await entrar(null, DATE, "Dani Cruz", "(11) 94444-0004");
await entrar(null, DATE, "Edu Prado", "(11) 95555-0005");
// Quem quer o Pedro e quem quer outro dia não devem ser avisados quando o João vaga.
await entrar(PEDRO, DATE, "Fabi Pedro", "(11) 96666-0006");
await entrar(null, plus(DATE, 1), "Gil Outro Dia", "(11) 97777-0007");
check("a fila tem 7 pessoas aguardando", (await naFila()) === 7, `n=${await naFila()}`);

// O cliente do João às 09:00 cancela pelo link.
const cancela1 = await as("anon", "select public.public_cancel_booking($1) as r", [t1.rows[0]?.r?.token]);
check("cancelamento público continua funcionando", !cancela1.error, cancela1.error?.message);

check("só 3 pessoas são avisadas por cancelamento", (await avisos("and channel = 'whatsapp'")) === 3, `n=${await avisos("and channel = 'whatsapp'")}`);
check("a mais antiga é avisada primeiro (Ana)", (await situacao("Ana Souza")) === "notified");
check("a segunda e a terceira também (Bia e Caio)", (await situacao("Bia Lima")) === "notified" && (await situacao("Caio Reis")) === "notified");
check("a quarta e a quinta seguem aguardando (Dani e Edu)", (await situacao("Dani Cruz")) === "waiting" && (await situacao("Edu Prado")) === "waiting");
check("quem quer outro profissional não é avisado", (await situacao("Fabi Pedro")) === "waiting");
check("quem quer outro dia não é avisado", (await situacao("Gil Outro Dia")) === "waiting");
check("o aviso grava a data em que foi registrado", (await db.query("select count(*)::int as n from public.waitlist_entries where status = 'notified' and notified_at is not null")).rows[0].n === 3);

const aviso = (await db.query("select recipient, payload from public.notifications where event_type = 'waitlist_slot_open' and channel = 'whatsapp' order by created_at, recipient limit 1")).rows[0];
check("o aviso vai para o telefone com +55", aviso?.recipient?.startsWith("+55"), aviso?.recipient);
check("quem informou e-mail recebe também por e-mail", (await avisos("and channel = 'email'")) === 2, `n=${await avisos("and channel = 'email'")}`);

// Segundo cancelamento: os dois que sobraram são avisados, e ninguém é avisado duas vezes.
const cancela2 = await as("anon", "select public.public_cancel_booking($1) as r", [t2.rows[0]?.r?.token]);
check("segundo cancelamento avisa Dani e Edu", !cancela2.error && (await situacao("Dani Cruz")) === "notified" && (await situacao("Edu Prado")) === "notified", cancela2.error?.message);
check("ninguém recebe aviso repetido (5 avisos de WhatsApp no total)", (await avisos("and channel = 'whatsapp'")) === 5, `n=${await avisos("and channel = 'whatsapp'")}`);

// Quem queria o Pedro só é avisado quando o horário do Pedro vaga.
const cancelaPedro = await as("anon", "select public.public_cancel_booking($1) as r", [t3.rows[0]?.r?.token]);
check("quando o Pedro vaga, quem queria o Pedro é avisado", !cancelaPedro.error && (await situacao("Fabi Pedro")) === "notified", cancelaPedro.error?.message);

// --- O aviso nunca atrapalha o cancelamento ---
// Com a página pública desligada ninguém consegue agendar: o cancelamento passa e a fila não é tocada.
const t4 = await agendar(JOAO, "09:00", "Cliente Quatro", "11970000004");
check("novo agendamento no horário que vagou funciona", !t4.error && !!t4.rows[0]?.r?.appointment_id, t4.error?.message);
// Hugo entra direto na tabela (o dia ainda tem horário livre, então a função pública o recusaria).
await db.query(
  "insert into public.waitlist_entries (company_id, service_id, wanted_date, customer_name, phone, token_hash) values ($1,$2,$3,'Hugo Fila','+5511988880008','hash-hugo')",
  [COMP, SVC, DATE],
);
await db.query("update public.companies set public_enabled = false where id = $1", [COMP]);
const semPagina = await db.query("update public.appointments set status = 'cancelled' where id = $1", [t4.rows[0]?.r?.appointment_id]).then(() => null, (e) => e);
check("com a página desligada, o cancelamento passa sem erro", semPagina === null, semPagina?.message);
check("com a página desligada, ninguém é avisado", (await situacao("Hugo Fila")) === "waiting", await situacao("Hugo Fila"));

// Resumo final.
const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} verificações passaram`);
process.exit(failed ? 1 : 0);
