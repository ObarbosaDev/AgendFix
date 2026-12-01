// Testes das funções puras dos pacotes de sessões. Rodam com: npm test (no diretório web).
// Usam o test runner nativo do Node, sem instalar nada.

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  availableSessions,
  formatPackageExpiry,
  formatPackageUsage,
  packageErrorMessage,
  packageStatus,
  remainingSessions,
  validatePackageForm,
} from "./pacotes.mapper.ts";
import type { PackageFormDTO, PackageRowDTO } from "@/dto/pacotes.dto";

const HOJE = "2026-12-10";

// Monta um pacote de teste, com valores padrão que cada teste pode trocar.
function pkg(overrides: Partial<PackageRowDTO> = {}): PackageRowDTO {
  return {
    id: "p1",
    service_id: "s1",
    total_sessions: 8,
    used_sessions: 3,
    price: 640,
    expires_at: null,
    created_at: "2026-12-01T10:00:00-03:00",
    services: { name: "Aula" },
    ...overrides,
  };
}

// Monta um formulário válido de teste.
function form(overrides: Partial<PackageFormDTO> = {}): PackageFormDTO {
  return { serviceId: "s1", sessions: "8", price: "640,00", expiresAt: "", ...overrides };
}

// --- remainingSessions ---

test("o saldo é o total menos o usado", () => {
  assert.equal(remainingSessions(pkg()), 5);
  assert.equal(remainingSessions(pkg({ total_sessions: 1, used_sessions: 0 })), 1);
});

test("o saldo nunca fica negativo", () => {
  assert.equal(remainingSessions(pkg({ total_sessions: 2, used_sessions: 5 })), 0);
});

// --- packageStatus ---

test("pacote com saldo e sem validade está ativo", () => {
  assert.equal(packageStatus(pkg(), HOJE), "active");
});

test("pacote sem saldo está esgotado", () => {
  assert.equal(packageStatus(pkg({ used_sessions: 8 }), HOJE), "exhausted");
});

test("pacote com validade anterior a hoje está vencido", () => {
  assert.equal(packageStatus(pkg({ expires_at: "2026-12-09" }), HOJE), "expired");
});

test("pacote que vence hoje ainda está ativo", () => {
  assert.equal(packageStatus(pkg({ expires_at: HOJE }), HOJE), "active");
});

test("esgotado vale mais que vencido", () => {
  assert.equal(packageStatus(pkg({ used_sessions: 8, expires_at: "2026-01-01" }), HOJE), "exhausted");
});

// --- formatPackageUsage / formatPackageExpiry ---

test("escreve o uso do pacote no plural e no singular", () => {
  assert.equal(formatPackageUsage(pkg()), "3 de 8 sessões usadas");
  assert.equal(formatPackageUsage(pkg({ total_sessions: 1, used_sessions: 0 })), "0 de 1 sessão usada");
});

test("escreve a validade ou diz que não há", () => {
  assert.equal(formatPackageExpiry("2026-12-31"), "Válido até 31/12/2026");
  assert.equal(formatPackageExpiry(null), "Sem validade");
});

// --- availableSessions ---

test("soma só as sessões dos pacotes ativos", () => {
  const lista = [
    pkg({ id: "a" }), // 5 restantes, ativo
    pkg({ id: "b", total_sessions: 4, used_sessions: 1 }), // 3 restantes, ativo
    pkg({ id: "c", used_sessions: 8 }), // esgotado
    pkg({ id: "d", expires_at: "2026-01-01" }), // vencido, com saldo que não vale mais
  ];
  assert.equal(availableSessions(lista, HOJE), 8);
});

test("sem pacotes, não há sessões disponíveis", () => {
  assert.equal(availableSessions([], HOJE), 0);
});

// --- validatePackageForm ---

test("formulário válido vira dados prontos, com preço em número", () => {
  assert.deepEqual(validatePackageForm(form(), HOJE), {
    ok: true,
    value: { serviceId: "s1", sessions: 8, price: 640, expiresAt: null },
  });
});

test("preço vazio vira nulo e aceita vírgula como decimal", () => {
  const semPreco = validatePackageForm(form({ price: "" }), HOJE);
  assert.ok(semPreco.ok && semPreco.value.price === null);
  const comVirgula = validatePackageForm(form({ price: "99,90" }), HOJE);
  assert.ok(comVirgula.ok && comVirgula.value.price === 99.9);
});

test("sem serviço devolve erro", () => {
  assert.deepEqual(validatePackageForm(form({ serviceId: "" }), HOJE), { ok: false, error: "Escolha o serviço do pacote." });
});

test("sessões fora de 1 a 200 ou não inteiras devolvem erro", () => {
  for (const sessions of ["0", "201", "2.5", "abc", ""]) {
    const r = validatePackageForm(form({ sessions }), HOJE);
    assert.equal(r.ok, false, `sessions="${sessions}"`);
  }
  assert.equal(validatePackageForm(form({ sessions: "1" }), HOJE).ok, true);
  assert.equal(validatePackageForm(form({ sessions: "200" }), HOJE).ok, true);
});

test("preço negativo ou texto devolve erro", () => {
  assert.deepEqual(validatePackageForm(form({ price: "-5" }), HOJE), { ok: false, error: "Preço inválido." });
  assert.deepEqual(validatePackageForm(form({ price: "caro" }), HOJE), { ok: false, error: "Preço inválido." });
});

test("validade passada devolve erro e a de hoje é aceita", () => {
  assert.deepEqual(validatePackageForm(form({ expiresAt: "2026-12-09" }), HOJE), {
    ok: false,
    error: "A validade não pode ser uma data passada.",
  });
  const hoje = validatePackageForm(form({ expiresAt: HOJE }), HOJE);
  assert.ok(hoje.ok && hoje.value.expiresAt === HOJE);
});

// --- packageErrorMessage ---

test("traduz os erros conhecidos do banco e usa um aviso genérico para os outros", () => {
  assert.equal(packageErrorMessage("sem permissão"), "Você não tem permissão para cadastrar pacotes.");
  assert.equal(packageErrorMessage("validade no passado"), "A validade não pode ser uma data passada.");
  assert.equal(packageErrorMessage("algo inesperado"), "Não foi possível cadastrar o pacote. Tente novamente.");
  assert.equal(packageErrorMessage(undefined), "Não foi possível cadastrar o pacote. Tente novamente.");
});
