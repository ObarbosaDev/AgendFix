// TESTE DOS PACOTES DE SESSÕES
// O que faz: aplica as migrations até o consumo do pacote e simula a equipe e usuários de fora da empresa.
// Checa: cadastro e validações, permissões, escrita só por função, consumo de uma sessão ao concluir o atendimento
// e os casos em que NÃO consome (falta, cancelado, outro serviço, outro cliente, vencido, sem saldo).
// Para rodar: node supabase/tests/pacotes.test.mjs
// Resultado esperado: todas as verificações PASS.

import { PGlite } from "@electric-sql/pglite"; // Postgres de teste, em memória
import { btree_gist } from "@electric-sql/pglite/contrib/btree_gist"; // extensão da regra de horário
import { readFileSync } from "node:fs"; // leitura dos arquivos SQL

// Migrations em ordem, até o consumo do pacote.
const MIGRATIONS = [
  "../migrations/20261116000000_fundacao.sql",
  "../migrations/20261116000100_revoga_anon.sql",
  "../migrations/20261116000200_operacoes.sql",
  "../migrations/20261116000300_agendamento_publico.sql",
  "../migrations/20261116000900_fechamento_e_protecao.sql",
  "../migrations/20261116002400_pacotes_do_cliente.sql",
  "../migrations/20261116002500_consumo_do_pacote.sql",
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

// Empresa com dois serviços, um profissional e dois clientes.
const COMP = (await as("authenticated", "select public.create_company('Estúdio Fixo', 'estudio-fixo') as id")).rows[0].id;
const SVC = (await as("authenticated", "insert into public.services (company_id, name, duration_minutes, price) values ($1,'Aula',60,100) returning id", [COMP])).rows[0].id;
const SVC2 = (await as("authenticated", "insert into public.services (company_id, name, duration_minutes, price) values ($1,'Massagem',60,150) returning id", [COMP])).rows[0].id;
const EMP = (await as("authenticated", "insert into public.employees (company_id, display_name) values ($1,'Carla') returning id", [COMP])).rows[0].id;
const ANA = (await db.query("insert into public.customers (company_id, name, phone) values ($1,'Ana','+5511911110001') returning id", [COMP])).rows[0].id;
const BIA = (await db.query("insert into public.customers (company_id, name, phone) values ($1,'Bia','+5511922220002') returning id", [COMP])).rows[0].id;

// Datas: tudo no futuro, cada atendimento em um dia diferente para nunca conflitar.
const dia = (n) => {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
let proximoDia = 30; // contador de dias para os atendimentos de teste
// Cria um atendimento confirmado (direto no banco) e devolve o id. Cada chamada usa um dia novo.
async function atendimento(customer, service = SVC, status = "confirmed", offsetDias = null) {
  const date = dia(offsetDias ?? proximoDia++);
  const r = await db.query(
    "insert into public.appointments (company_id, employee_id, service_id, customer_id, starts_at, ends_at, status) values ($1,$2,$3,$4,$5,$6,$7) returning id",
    [COMP, EMP, service, customer, `${date}T10:00:00-03:00`, `${date}T11:00:00-03:00`, status],
  );
  return r.rows[0].id;
}
// Fecha um atendimento como o painel faz, pela função do banco.
const concluir = (id, status = "completed") =>
  as("authenticated", "select public.app_set_appointment_outcome($1, $2, 'pix', 100) as r", [id, status]);
const pacote = async (id) => (await db.query("select total_sessions, used_sessions from public.customer_packages where id = $1", [id])).rows[0];
const doAtendimento = async (id) => (await db.query("select package_id from public.appointments where id = $1", [id])).rows[0].package_id;
const criar = (customer, service, sessions, price = null, expires = null, sub = OWNER) =>
  as("authenticated", "select public.app_create_package($1,$2,$3,$4,$5) as r", [customer, service, sessions, price, expires], sub);

// --- Cadastro e validações ---
const p1 = await criar(ANA, SVC, 8, 640);
const P1 = p1.rows[0]?.r?.id;
check("equipe cadastra um pacote de 8 sessões", !p1.error && !!P1, p1.error?.message);
check("o pacote nasce com 8 sessões e nenhuma usada", (await pacote(P1))?.total_sessions === 8 && (await pacote(P1))?.used_sessions === 0);

const recusa = async (nome, promessa, mensagem) => {
  const r = await promessa;
  check(nome, r.error?.message === mensagem, r.error?.message ?? "aceito (falha)");
};
await recusa("cliente inexistente é recusado", criar("99999999-9999-9999-9999-999999999999", SVC, 4), "cliente não encontrado");
await recusa("serviço de outra empresa é recusado", criar(ANA, "99999999-9999-9999-9999-999999999999", 4), "serviço inválido");
await recusa("zero sessões é recusado", criar(ANA, SVC, 0), "número de sessões inválido");
await recusa("mais de 200 sessões é recusado", criar(ANA, SVC, 201), "número de sessões inválido");
await recusa("preço negativo é recusado", criar(ANA, SVC, 4, -1), "preço inválido");
await recusa("validade no passado é recusada", criar(ANA, SVC, 4, null, dia(-1)), "validade no passado");
await recusa("usuário de outra empresa não cadastra", criar(ANA, SVC, 4, null, null, STRANGER), "sem permissão");
const visitante = await as("anon", "select public.app_create_package($1,$2,4) as r", [ANA, SVC]);
check("visitante não executa a função", visitante.error !== null, visitante.error?.message ?? "executou (falha)");

// --- Escrita direta e privacidade ---
const insDireto = await as("authenticated", "insert into public.customer_packages (company_id, customer_id, service_id, total_sessions) values ($1,$2,$3,5)", [COMP, ANA, SVC]);
check("equipe não grava pacote direto na tabela", insDireto.error !== null, insDireto.error?.message ?? "gravou (falha)");
const updDireto = await as("authenticated", "update public.customer_packages set used_sessions = 0, total_sessions = 99 where id = $1", [P1]);
check("equipe não altera o saldo direto", updDireto.error !== null, updDireto.error?.message ?? "alterou (falha)");
const foraLe = await as("authenticated", "select id from public.customer_packages", [], STRANGER);
check("usuário de outra empresa não vê pacotes", foraLe.rows.length === 0, `n=${foraLe.rows.length}`);
const visitanteLe = await as("anon", "select id from public.customer_packages");
check("visitante não lê pacotes", visitanteLe.error !== null, visitanteLe.error?.message ?? "leu (falha)");

// Pacote sem uso pode ser apagado pelo dono; depois de usado, não.
const descartavel = (await criar(BIA, SVC, 2)).rows[0].r.id;
const apaga = await as("authenticated", "delete from public.customer_packages where id = $1 returning id", [descartavel]);
check("dono apaga pacote ainda não usado", apaga.rows.length === 1, apaga.error?.message);

// --- Consumo ao concluir ---
const a1 = await atendimento(ANA);
const c1 = await concluir(a1);
check("concluir o atendimento funciona", !c1.error, c1.error?.message);
check("concluir consome 1 sessão (1 de 8)", (await pacote(P1)).used_sessions === 1, `used=${(await pacote(P1)).used_sessions}`);
check("o atendimento guarda qual pacote pagou", (await doAtendimento(a1)) === P1);

const usado = await as("authenticated", "delete from public.customer_packages where id = $1 returning id", [P1]);
check("pacote já usado não pode ser apagado", usado.rows.length === 0, `apagou ${usado.rows.length}`);

// Falta e cancelamento não consomem.
const a2 = await atendimento(ANA);
await concluir(a2, "no_show");
check("falta não consome sessão", (await pacote(P1)).used_sessions === 1 && (await doAtendimento(a2)) === null);
const a3 = await atendimento(ANA);
await db.query("update public.appointments set status = 'cancelled' where id = $1", [a3]);
check("cancelamento não consome sessão", (await pacote(P1)).used_sessions === 1);

// Outro serviço e outro cliente não consomem.
const a4 = await atendimento(ANA, SVC2);
await concluir(a4);
check("serviço diferente do pacote não consome", (await pacote(P1)).used_sessions === 1 && (await doAtendimento(a4)) === null);
const a5 = await atendimento(BIA);
await concluir(a5);
check("outro cliente não consome o pacote da Ana", (await pacote(P1)).used_sessions === 1 && (await doAtendimento(a5)) === null);

// Fechar duas vezes é recusado e não consome de novo.
const dobro = await concluir(a1);
check("fechar de novo é recusado e não consome outra sessão", dobro.error !== null && (await pacote(P1)).used_sessions === 1, dobro.error?.message ?? "aceito (falha)");

// --- Validade ---
// Pacote que vence antes da data do atendimento não é usado (criado direto, pois a função recusa validade passada).
const vencido = (await db.query("insert into public.customer_packages (company_id, customer_id, service_id, total_sessions, expires_at) values ($1,$2,$3,5,$4) returning id", [COMP, BIA, SVC, dia(5)])).rows[0].id;
const a6 = await atendimento(BIA, SVC, "confirmed", 40); // 40 dias à frente: depois do vencimento
await concluir(a6);
check("pacote vencido na data do atendimento não é consumido", (await pacote(vencido)).used_sessions === 0 && (await doAtendimento(a6)) === null);

// --- Ordem de uso ---
// O que vence primeiro é usado primeiro; sem validade fica por último.
const semValidade = (await criar(BIA, SVC, 3)).rows[0].r.id;
const venceLogo = (await criar(BIA, SVC, 3, null, dia(60))).rows[0].r.id;
const venceDepois = (await criar(BIA, SVC, 3, null, dia(90))).rows[0].r.id;
const a7 = await atendimento(BIA, SVC, "confirmed", 45);
await concluir(a7);
check("usa primeiro o pacote que vence antes", (await doAtendimento(a7)) === venceLogo && (await pacote(venceLogo)).used_sessions === 1);
check("o pacote sem validade fica por último", (await pacote(semValidade)).used_sessions === 0 && (await pacote(venceDepois)).used_sessions === 0);

// --- Saldo esgotado ---
const unica = (await criar(ANA, SVC2, 1)).rows[0].r.id;
const b1 = await atendimento(ANA, SVC2);
const b2 = await atendimento(ANA, SVC2);
await concluir(b1);
await concluir(b2);
const final = await pacote(unica);
check("pacote de 1 sessão esgota na primeira conclusão", final.used_sessions === 1 && final.total_sessions === 1);
check("sem saldo, o segundo atendimento conclui sem pacote", (await doAtendimento(b1)) === unica && (await doAtendimento(b2)) === null);

// Resumo final.
const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} verificações passaram`);
process.exit(failed ? 1 : 0);
