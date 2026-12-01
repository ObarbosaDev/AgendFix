// Funções puras da fila de espera. Não acessam banco nem rede,
// então são fáceis de testar (ver fila.mapper.test.ts ao lado).

import type { GroupedWaitlistDTO, WaitlistRowDTO } from "@/dto/fila.dto";

// Separa a fila entre quem aguarda e quem já foi avisado, mantendo a ordem de chegada dentro de cada dia.
// Entrada: linhas da fila.
// Saída: { waiting, notified }, cada lista ordenada por dia desejado e depois por ordem de entrada.
export function groupWaitlist(rows: WaitlistRowDTO[]): GroupedWaitlistDTO {
  const byDayThenArrival = (a: WaitlistRowDTO, b: WaitlistRowDTO) =>
    a.wanted_date.localeCompare(b.wanted_date) || new Date(a.created_at).getTime() - new Date(b.created_at).getTime();
  return {
    waiting: rows.filter((r) => r.status === "waiting").sort(byDayThenArrival),
    notified: rows.filter((r) => r.status === "notified").sort(byDayThenArrival),
  };
}

// Formata o dia desejado, ex.: "seg., 07/12".
// Entrada: data AAAA-MM-DD.
// Saída: dia da semana abreviado e dia/mês.
export function formatWantedDate(date: string): string {
  const d = new Date(`${date}T12:00:00Z`); // meio-dia UTC evita virar de dia por causa do fuso
  const weekday = d.toLocaleDateString("pt-BR", { weekday: "short", timeZone: "UTC" });
  const dayMonth = d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", timeZone: "UTC" });
  return `${weekday} ${dayMonth}`;
}

// Formata o telefone guardado (+5511999998888) para leitura, ex.: "(11) 99999-8888".
// Entrada: telefone com +55. Saída: telefone formatado; devolve o texto original se não reconhecer o padrão.
export function formatPhone(phone: string): string {
  const digits = phone.replace(/\D/g, "").replace(/^55/, ""); // tira o código do país
  if (digits.length === 11) return `(${digits.slice(0, 2)}) ${digits.slice(2, 7)}-${digits.slice(7)}`;
  if (digits.length === 10) return `(${digits.slice(0, 2)}) ${digits.slice(2, 6)}-${digits.slice(6)}`;
  return phone;
}

// Monta o link do WhatsApp com a mensagem pronta para avisar a pessoa da fila.
// Entrada: nome, telefone com +55, dia desejado (AAAA-MM-DD) e nome da empresa.
// Saída: endereço wa.me com o texto já codificado.
export function waitlistWhatsappLink(name: string, phone: string, wantedDate: string, companyName: string): string {
  const firstName = name.trim().split(/\s+/)[0];
  const text = `Olá, ${firstName}! Aqui é da ${companyName}. Vagou um horário em ${formatWantedDate(wantedDate)}. Quer agendar?`;
  return `https://wa.me/${phone.replace(/\D/g, "")}?text=${encodeURIComponent(text)}`;
}

// Traduz o erro da função do banco para uma frase clara para o cliente.
// Entrada: mensagem do banco. Saída: texto para a tela; mensagens desconhecidas viram um aviso genérico.
export function waitlistErrorMessage(message: string | undefined): string {
  const known: Record<string, string> = {
    "há horários livres neste dia": "Ainda há horários livres neste dia. Escolha um deles para agendar.",
    "você já está na fila para este dia": "Você já está na fila para este dia.",
    "telefone inválido": "Confira o telefone, com DDD.",
    "nome inválido": "Informe seu nome.",
    "e-mail inválido": "Confira o e-mail.",
    "data inválida": "Escolha um dia a partir de hoje, até 60 dias à frente.",
  };
  if (message && known[message]) return known[message];
  if (message?.startsWith("você já está em 3 filas")) return "Você já está em 3 filas. Saia de uma antes de entrar em outra.";
  if (message?.startsWith("muitas tentativas")) return "Muitas tentativas. Tente de novo em alguns minutos.";
  return "Não foi possível entrar na fila. Tente novamente.";
}
