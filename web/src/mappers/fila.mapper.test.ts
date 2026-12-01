// Testes das funções puras da fila de espera. Rodam com: npm test (no diretório web).
// Usam o test runner nativo do Node, sem instalar nada.

import { test } from "node:test";
import assert from "node:assert/strict";
import { formatPhone, formatWantedDate, groupWaitlist, waitlistErrorMessage, waitlistWhatsappLink } from "./fila.mapper.ts";
import type { WaitlistRowDTO } from "@/dto/fila.dto";

// Monta uma linha da fila de teste, com valores padrão que cada teste pode trocar.
function row(overrides: Partial<WaitlistRowDTO> = {}): WaitlistRowDTO {
  return {
    id: "w1",
    wanted_date: "2026-12-07",
    customer_name: "Ana Souza",
    phone: "+5511911110001",
    email: null,
    status: "waiting",
    created_at: "2026-12-01T10:00:00-03:00",
    notified_at: null,
    employee_id: null,
    services: { name: "Corte" },
    employees: null,
    ...overrides,
  };
}

// --- groupWaitlist ---

test("separa quem aguarda de quem já foi avisado", () => {
  const g = groupWaitlist([
    row({ id: "a" }),
    row({ id: "b", status: "notified", notified_at: "2026-12-02T09:00:00-03:00" }),
  ]);
  assert.deepEqual(g.waiting.map((r) => r.id), ["a"]);
  assert.deepEqual(g.notified.map((r) => r.id), ["b"]);
});

test("ordena por dia desejado e, no mesmo dia, por ordem de chegada", () => {
  const g = groupWaitlist([
    row({ id: "tarde", wanted_date: "2026-12-07", created_at: "2026-12-01T15:00:00-03:00" }),
    row({ id: "outro-dia", wanted_date: "2026-12-05", created_at: "2026-12-01T18:00:00-03:00" }),
    row({ id: "cedo", wanted_date: "2026-12-07", created_at: "2026-12-01T09:00:00-03:00" }),
  ]);
  assert.deepEqual(g.waiting.map((r) => r.id), ["outro-dia", "cedo", "tarde"]);
});

test("fila vazia devolve duas listas vazias", () => {
  assert.deepEqual(groupWaitlist([]), { waiting: [], notified: [] });
});

test("status desconhecido não entra em nenhuma lista", () => {
  const g = groupWaitlist([row({ status: "qualquer" })]);
  assert.equal(g.waiting.length + g.notified.length, 0);
});

// --- formatWantedDate ---

test("formata o dia desejado com dia da semana", () => {
  assert.equal(formatWantedDate("2026-12-07"), "seg. 07/12");
  assert.equal(formatWantedDate("2026-12-31"), "qui. 31/12");
});

// --- formatPhone ---

test("formata celular de 11 dígitos e fixo de 10, ignorando o +55", () => {
  assert.equal(formatPhone("+5511999998888"), "(11) 99999-8888");
  assert.equal(formatPhone("+551133334444"), "(11) 3333-4444");
});

test("telefone fora do padrão volta como veio", () => {
  assert.equal(formatPhone("123"), "123");
});

// --- waitlistWhatsappLink ---

test("link do WhatsApp usa só dígitos e a mensagem codificada", () => {
  const link = waitlistWhatsappLink("Ana Souza", "+5511911110001", "2026-12-07", "Barbearia Central");
  assert.ok(link.startsWith("https://wa.me/5511911110001?text="));
  const text = decodeURIComponent(link.split("?text=")[1]);
  assert.equal(text, "Olá, Ana! Aqui é da Barbearia Central. Vagou um horário em seg. 07/12. Quer agendar?");
});

test("o link usa só o primeiro nome, mesmo com espaços sobrando", () => {
  const link = waitlistWhatsappLink("  Maria   da Silva ", "+5511911110001", "2026-12-07", "Oficina");
  assert.ok(decodeURIComponent(link).includes("Olá, Maria!"));
});

test("nome com acento e símbolos não quebra o endereço", () => {
  const link = waitlistWhatsappLink("João", "+5511911110001", "2026-12-07", "Café & Cia");
  assert.ok(!link.includes(" "));
  assert.ok(!link.includes("&Cia")); // o & do nome precisa estar codificado
});

// --- waitlistErrorMessage ---

test("traduz os erros conhecidos do banco", () => {
  assert.equal(waitlistErrorMessage("há horários livres neste dia"), "Ainda há horários livres neste dia. Escolha um deles para agendar.");
  assert.equal(waitlistErrorMessage("você já está na fila para este dia"), "Você já está na fila para este dia.");
  assert.equal(waitlistErrorMessage("telefone inválido"), "Confira o telefone, com DDD.");
  assert.equal(waitlistErrorMessage("data inválida"), "Escolha um dia a partir de hoje, até 60 dias à frente.");
});

test("traduz os erros de limite, que começam com o mesmo texto", () => {
  assert.equal(
    waitlistErrorMessage("você já está em 3 filas. Saia de uma antes de entrar em outra"),
    "Você já está em 3 filas. Saia de uma antes de entrar em outra.",
  );
  assert.equal(waitlistErrorMessage("muitas tentativas nesta empresa. Tente em alguns minutos"), "Muitas tentativas. Tente de novo em alguns minutos.");
});

test("erro desconhecido ou ausente vira aviso genérico", () => {
  assert.equal(waitlistErrorMessage("algo inesperado"), "Não foi possível entrar na fila. Tente novamente.");
  assert.equal(waitlistErrorMessage(undefined), "Não foi possível entrar na fila. Tente novamente.");
});
