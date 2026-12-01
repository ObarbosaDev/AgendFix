// Testes das funções puras dos ciclos de atendimentos recorrentes. Rodam com: npm test (no diretório web).
// Usam o test runner nativo do Node, sem instalar nada.

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  cycleErrorMessage,
  employeesForService,
  formatCycleDate,
  intervalLabel,
  skipReasonLabel,
  summarizeCycleResult,
  upcomingBySeries,
  validateCycleForm,
} from "./ciclos.mapper.ts";
import type { CycleFormDTO, SeriesAppointmentDTO } from "@/dto/ciclos.dto";

const AGORA = "2026-12-10T12:00:00-03:00";

// Monta um formulário válido de teste, com valores padrão que cada teste pode trocar.
function form(overrides: Partial<CycleFormDTO> = {}): CycleFormDTO {
  return { serviceId: "s1", employeeId: "e1", date: "2026-12-14", time: "10:00", intervalDays: "7", occurrences: "4", ...overrides };
}

// Monta um atendimento de ciclo de teste.
function appt(overrides: Partial<SeriesAppointmentDTO> = {}): SeriesAppointmentDTO {
  return { id: "a1", series_id: "c1", starts_at: "2026-12-14T10:00:00-03:00", status: "confirmed", ...overrides };
}

// --- intervalLabel ---

test("escreve a frequência do ciclo", () => {
  assert.equal(intervalLabel(7), "Toda semana");
  assert.equal(intervalLabel(14), "A cada 2 semanas");
  assert.equal(intervalLabel(28), "A cada 4 semanas");
  assert.equal(intervalLabel(10), "A cada 10 dias");
});

// --- validateCycleForm ---

test("formulário válido vira dados prontos, com o horário de São Paulo", () => {
  assert.deepEqual(validateCycleForm(form(), AGORA), {
    ok: true,
    value: { serviceId: "s1", employeeId: "e1", startsAt: "2026-12-14T10:00:00-03:00", intervalDays: 7, occurrences: 4 },
  });
});

test("falta de serviço, profissional, data ou horário devolve erro", () => {
  assert.deepEqual(validateCycleForm(form({ serviceId: "" }), AGORA), { ok: false, error: "Escolha o serviço." });
  assert.deepEqual(validateCycleForm(form({ employeeId: "" }), AGORA), { ok: false, error: "Escolha o profissional." });
  assert.deepEqual(validateCycleForm(form({ date: "" }), AGORA), { ok: false, error: "Informe a data e o horário da primeira vez." });
  assert.deepEqual(validateCycleForm(form({ time: "" }), AGORA), { ok: false, error: "Informe a data e o horário da primeira vez." });
});

test("só aceita frequência de 7, 14 ou 28 dias", () => {
  for (const intervalDays of ["7", "14", "28"]) assert.equal(validateCycleForm(form({ intervalDays }), AGORA).ok, true);
  for (const intervalDays of ["1", "10", "30", "", "abc"]) {
    assert.deepEqual(validateCycleForm(form({ intervalDays }), AGORA), { ok: false, error: "Escolha a frequência." });
  }
});

test("só aceita de 2 a 52 datas inteiras", () => {
  for (const occurrences of ["2", "52"]) assert.equal(validateCycleForm(form({ occurrences }), AGORA).ok, true);
  for (const occurrences of ["1", "0", "53", "3.5", "abc", ""]) {
    assert.equal(validateCycleForm(form({ occurrences }), AGORA).ok, false, `occurrences="${occurrences}"`);
  }
});

test("a primeira data precisa ser no futuro", () => {
  assert.deepEqual(validateCycleForm(form({ date: "2026-12-10", time: "11:00" }), AGORA), {
    ok: false,
    error: "A primeira data precisa ser no futuro.",
  });
  assert.equal(validateCycleForm(form({ date: "2026-12-10", time: "12:01" }), AGORA).ok, true);
});

test("data inexistente devolve erro", () => {
  assert.deepEqual(validateCycleForm(form({ date: "2026-13-45" }), AGORA), { ok: false, error: "Data ou horário inválido." });
});

// --- employeesForService ---

test("filtra só os profissionais que atendem o serviço", () => {
  const equipe = [{ id: "e1" }, { id: "e2" }, { id: "e3" }];
  const links = [
    { employee_id: "e1", service_id: "s1" },
    { employee_id: "e3", service_id: "s1" },
    { employee_id: "e2", service_id: "s2" },
  ];
  assert.deepEqual(employeesForService(equipe, links, "s1").map((e) => e.id), ["e1", "e3"]);
  assert.deepEqual(employeesForService(equipe, links, "s2").map((e) => e.id), ["e2"]);
  assert.deepEqual(employeesForService(equipe, links, "s9"), []);
});

// --- skipReasonLabel / formatCycleDate ---

test("traduz o motivo de uma data pulada", () => {
  assert.equal(skipReasonLabel("bloqueio"), "dia bloqueado na agenda");
  assert.equal(skipReasonLabel("ocupado"), "horário ocupado");
  assert.equal(skipReasonLabel("fora do expediente"), "fora do expediente");
  assert.equal(skipReasonLabel("outro"), "indisponível");
});

test("formata a data do ciclo no relógio de São Paulo", () => {
  assert.equal(formatCycleDate("2026-12-14T10:00:00-03:00"), "seg., 14/12, 10:00");
  // 13:00 UTC é 10:00 em São Paulo.
  assert.equal(formatCycleDate("2026-12-14T13:00:00+00:00"), "seg., 14/12, 10:00");
});

// --- summarizeCycleResult ---

test("resume só com os criados quando nada é pulado", () => {
  const r = summarizeCycleResult({
    series_id: "c1",
    created: [
      { id: "1", starts_at: "2026-12-14T10:00:00-03:00" },
      { id: "2", starts_at: "2026-12-21T10:00:00-03:00" },
    ],
    skipped: [],
  });
  assert.deepEqual(r, { headline: "2 atendimentos criados.", skipped: [] });
});

test("resume no singular e lista as datas puladas com o motivo", () => {
  const r = summarizeCycleResult({
    series_id: "c1",
    created: [{ id: "1", starts_at: "2026-12-14T10:00:00-03:00" }],
    skipped: [
      { starts_at: "2026-12-21T10:00:00-03:00", reason: "bloqueio" },
      { starts_at: "2026-12-28T10:00:00-03:00", reason: "ocupado" },
    ],
  });
  assert.equal(r.headline, "1 atendimento criado.");
  assert.deepEqual(r.skipped, ["seg., 21/12, 10:00: dia bloqueado na agenda", "seg., 28/12, 10:00: horário ocupado"]);
});

// --- upcomingBySeries ---

test("conta só o que ainda vem pela frente e continua aberto", () => {
  const rows = [
    appt({ id: "a", starts_at: "2026-12-14T10:00:00-03:00" }), // futuro, aberto
    appt({ id: "b", starts_at: "2026-12-21T10:00:00-03:00", status: "pending_confirmation" }), // futuro, aguardando
    appt({ id: "c", starts_at: "2026-12-28T10:00:00-03:00", status: "cancelled" }), // cancelado
    appt({ id: "d", starts_at: "2026-12-01T10:00:00-03:00" }), // já passou
    appt({ id: "e", starts_at: "2026-12-30T10:00:00-03:00", status: "completed" }), // concluído
  ];
  assert.deepEqual(upcomingBySeries(rows, AGORA), { c1: 2 });
});

test("agrupa por ciclo e mantém ciclos sem nada pela frente com zero", () => {
  const rows = [
    appt({ id: "a", series_id: "c1" }),
    appt({ id: "b", series_id: "c2", status: "cancelled" }),
    appt({ id: "c", series_id: "c2", starts_at: "2026-12-01T10:00:00-03:00" }),
  ];
  assert.deepEqual(upcomingBySeries(rows, AGORA), { c1: 1, c2: 0 });
  assert.deepEqual(upcomingBySeries([], AGORA), {});
});

// --- cycleErrorMessage ---

test("traduz os erros conhecidos do banco e usa um aviso genérico para os outros", () => {
  assert.equal(cycleErrorMessage("horário no passado"), "A primeira data precisa ser no futuro.");
  assert.ok(cycleErrorMessage("nenhum horário disponível").startsWith("Nenhuma das datas está disponível."));
  assert.equal(cycleErrorMessage("profissional não atende este serviço"), "Este profissional não atende o serviço escolhido.");
  assert.equal(cycleErrorMessage("algo inesperado"), "Não foi possível agendar o ciclo. Tente novamente.");
  assert.equal(cycleErrorMessage(undefined), "Não foi possível agendar o ciclo. Tente novamente.");
});
