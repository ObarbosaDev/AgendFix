// Testes das funções puras dos bloqueios de agenda. Rodam com: npm test (no diretório web).
// Usam o test runner nativo do Node, sem instalar nada.

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  buildExceptionRange,
  conflictsMessage,
  exceptionScope,
  formatExceptionPeriod,
  groupExceptions,
} from "./bloqueios.mapper.ts";
import type { ExceptionFormDTO, ExceptionRowDTO } from "@/dto/bloqueios.dto";

// Monta um formulário de teste, com valores padrão que cada teste pode trocar.
function form(overrides: Partial<ExceptionFormDTO> = {}): ExceptionFormDTO {
  return {
    employeeId: "",
    startDate: "2026-12-07",
    endDate: "2026-12-07",
    allDay: false,
    startTime: "09:00",
    endTime: "12:00",
    reason: "",
    ...overrides,
  };
}

// Monta um bloqueio de teste.
function row(overrides: Partial<ExceptionRowDTO> = {}): ExceptionRowDTO {
  return {
    id: "x1",
    starts_at: "2026-12-07T09:00:00-03:00",
    ends_at: "2026-12-07T12:00:00-03:00",
    reason: null,
    employee_id: null,
    employees: null,
    ...overrides,
  };
}

// --- buildExceptionRange ---

test("bloqueio com horário vira intervalo de São Paulo", () => {
  const r = buildExceptionRange(form());
  assert.deepEqual(r, { ok: true, startsAt: "2026-12-07T09:00:00-03:00", endsAt: "2026-12-07T12:00:00-03:00" });
});

test("dia inteiro vai de meia-noite até meia-noite do dia seguinte", () => {
  const r = buildExceptionRange(form({ allDay: true, startTime: "", endTime: "" }));
  assert.deepEqual(r, { ok: true, startsAt: "2026-12-07T00:00:00-03:00", endsAt: "2026-12-08T00:00:00-03:00" });
});

test("férias de vários dias incluem o último dia inteiro", () => {
  const r = buildExceptionRange(form({ allDay: true, startDate: "2026-12-28", endDate: "2027-01-02" }));
  assert.deepEqual(r, { ok: true, startsAt: "2026-12-28T00:00:00-03:00", endsAt: "2027-01-03T00:00:00-03:00" });
});

test("dia inteiro no fim de fevereiro de ano bissexto passa para 29", () => {
  const r = buildExceptionRange(form({ allDay: true, startDate: "2028-02-28", endDate: "2028-02-28" }));
  assert.deepEqual(r, { ok: true, startsAt: "2028-02-28T00:00:00-03:00", endsAt: "2028-02-29T00:00:00-03:00" });
});

test("sem data final, vale um dia só", () => {
  const r = buildExceptionRange(form({ endDate: "", allDay: true }));
  assert.deepEqual(r, { ok: true, startsAt: "2026-12-07T00:00:00-03:00", endsAt: "2026-12-08T00:00:00-03:00" });
});

test("sem data inicial devolve erro", () => {
  assert.deepEqual(buildExceptionRange(form({ startDate: "" })), { ok: false, error: "Informe a data de início." });
});

test("data final antes da inicial devolve erro", () => {
  const r = buildExceptionRange(form({ endDate: "2026-12-01" }));
  assert.deepEqual(r, { ok: false, error: "A data final não pode ser antes da inicial." });
});

test("sem horários, quando não é dia inteiro, devolve erro", () => {
  const r = buildExceptionRange(form({ startTime: "", endTime: "" }));
  assert.deepEqual(r, { ok: false, error: "Informe o horário de início e de fim." });
});

test("fim igual ou antes do início no mesmo dia devolve erro", () => {
  assert.equal(buildExceptionRange(form({ startTime: "12:00", endTime: "12:00" })).ok, false);
  assert.equal(buildExceptionRange(form({ startTime: "12:00", endTime: "09:00" })).ok, false);
});

test("horários em dias diferentes são aceitos", () => {
  const r = buildExceptionRange(form({ endDate: "2026-12-08", startTime: "18:00", endTime: "08:00" }));
  assert.deepEqual(r, { ok: true, startsAt: "2026-12-07T18:00:00-03:00", endsAt: "2026-12-08T08:00:00-03:00" });
});

// --- formatExceptionPeriod ---

test("formata bloqueio de um dia inteiro", () => {
  assert.equal(formatExceptionPeriod("2026-12-07T00:00:00-03:00", "2026-12-08T00:00:00-03:00"), "07/12, dia inteiro");
});

test("formata bloqueio de vários dias inteiros", () => {
  assert.equal(
    formatExceptionPeriod("2026-12-28T00:00:00-03:00", "2027-01-03T00:00:00-03:00"),
    "28/12 a 02/01, dia inteiro",
  );
});

test("formata bloqueio com horário no mesmo dia", () => {
  assert.equal(formatExceptionPeriod("2026-12-07T09:00:00-03:00", "2026-12-07T12:00:00-03:00"), "07/12, 09:00 às 12:00");
});

test("formata bloqueio com horário atravessando dias", () => {
  assert.equal(
    formatExceptionPeriod("2026-12-07T18:00:00-03:00", "2026-12-08T08:00:00-03:00"),
    "07/12 18:00 a 08/12 08:00",
  );
});

// --- exceptionScope ---

test("bloqueio sem profissional vale para a empresa toda", () => {
  assert.equal(exceptionScope(row()), "Empresa toda");
});

test("bloqueio de profissional mostra o nome, venha como objeto ou lista", () => {
  assert.equal(exceptionScope(row({ employee_id: "e1", employees: { display_name: "João" } })), "João");
  assert.equal(exceptionScope(row({ employee_id: "e1", employees: [{ display_name: "Pedro" }] })), "Pedro");
});

test("profissional que não vem na consulta aparece como removido", () => {
  assert.equal(exceptionScope(row({ employee_id: "e1", employees: null })), "Profissional removido");
});

// --- groupExceptions ---

test("separa o que está valendo do que ainda vai começar e descarta o que acabou", () => {
  const now = "2026-12-07T10:00:00-03:00";
  const rows = [
    row({ id: "futuro", starts_at: "2026-12-10T09:00:00-03:00", ends_at: "2026-12-10T12:00:00-03:00" }),
    row({ id: "agora" }), // 09:00 às 12:00, o instante atual cai dentro
    row({ id: "passado", starts_at: "2026-12-01T09:00:00-03:00", ends_at: "2026-12-01T12:00:00-03:00" }),
  ];
  const g = groupExceptions(rows, now);
  assert.deepEqual(g.ongoing.map((r) => r.id), ["agora"]);
  assert.deepEqual(g.upcoming.map((r) => r.id), ["futuro"]);
});

test("os próximos bloqueios ficam em ordem de início", () => {
  const now = "2026-12-01T00:00:00-03:00";
  const rows = [
    row({ id: "c", starts_at: "2026-12-20T09:00:00-03:00", ends_at: "2026-12-20T12:00:00-03:00" }),
    row({ id: "a", starts_at: "2026-12-05T09:00:00-03:00", ends_at: "2026-12-05T12:00:00-03:00" }),
    row({ id: "b", starts_at: "2026-12-10T09:00:00-03:00", ends_at: "2026-12-10T12:00:00-03:00" }),
  ];
  assert.deepEqual(groupExceptions(rows, now).upcoming.map((r) => r.id), ["a", "b", "c"]);
});

test("bloqueio que termina exatamente agora já não vale", () => {
  const g = groupExceptions([row()], "2026-12-07T12:00:00-03:00");
  assert.equal(g.ongoing.length + g.upcoming.length, 0);
});

// --- conflictsMessage ---

test("aviso de atendimentos atingidos concorda com o número", () => {
  assert.equal(conflictsMessage(0), "");
  assert.equal(conflictsMessage(1), "Há 1 atendimento marcado nesse período. Remarque ou cancele na agenda.");
  assert.equal(conflictsMessage(3), "Há 3 atendimentos marcados nesse período. Remarque ou cancele na agenda.");
});
