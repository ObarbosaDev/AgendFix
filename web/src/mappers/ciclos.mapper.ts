// Funções puras dos ciclos de atendimentos recorrentes. Não acessam banco nem rede,
// então são fáceis de testar (ver ciclos.mapper.test.ts ao lado).

import type { CycleFormDTO, CycleInputDTO, CycleResultDTO, SeriesAppointmentDTO } from "@/dto/ciclos.dto";

// O Brasil não usa horário de verão desde 2019, então São Paulo é sempre UTC-03:00.
const SAO_PAULO_OFFSET = "-03:00";

// Resultado de validar o formulário: ou os dados prontos, ou a mensagem do que está errado.
export type CycleValidation = { ok: true; value: CycleInputDTO } | { ok: false; error: string };

// Escreve a frequência do ciclo.
export function intervalLabel(days: number): string {
  if (days === 7) return "Toda semana";
  if (days === 14) return "A cada 2 semanas";
  if (days === 28) return "A cada 4 semanas";
  return `A cada ${days} dias`;
}

// Valida o formulário e converte os campos para o que o banco espera.
// Regras: serviço e profissional escolhidos, data e hora, frequência de 7, 14 ou 28 dias, 2 a 52 datas
// e a primeira data no futuro.
// Entrada: campos do formulário e o instante atual em ISO. Saída: dados prontos ou a mensagem de erro.
export function validateCycleForm(form: CycleFormDTO, nowIso: string): CycleValidation {
  if (!form.serviceId) return { ok: false, error: "Escolha o serviço." };
  if (!form.employeeId) return { ok: false, error: "Escolha o profissional." };
  if (!form.date || !form.time) return { ok: false, error: "Informe a data e o horário da primeira vez." };

  const intervalDays = Number(form.intervalDays);
  if (![7, 14, 28].includes(intervalDays)) return { ok: false, error: "Escolha a frequência." };

  const occurrences = Number(form.occurrences);
  if (!Number.isInteger(occurrences) || occurrences < 2 || occurrences > 52) {
    return { ok: false, error: "O número de datas precisa ser de 2 a 52." };
  }

  const startsAt = `${form.date}T${form.time}:00${SAO_PAULO_OFFSET}`;
  if (Number.isNaN(new Date(startsAt).getTime())) return { ok: false, error: "Data ou horário inválido." };
  if (new Date(startsAt).getTime() <= new Date(nowIso).getTime()) {
    return { ok: false, error: "A primeira data precisa ser no futuro." };
  }

  return { ok: true, value: { serviceId: form.serviceId, employeeId: form.employeeId, startsAt, intervalDays, occurrences } };
}

// Filtra os profissionais que atendem um serviço.
// Entrada: profissionais, pares profissional e serviço, e o serviço escolhido.
// Saída: só os profissionais ligados ao serviço; lista vazia se nenhum atende.
export function employeesForService<E extends { id: string }>(
  employees: E[],
  links: { employee_id: string; service_id: string }[],
  serviceId: string,
): E[] {
  const allowed = new Set(links.filter((l) => l.service_id === serviceId).map((l) => l.employee_id));
  return employees.filter((e) => allowed.has(e.id));
}

// Texto do motivo de uma data pulada.
export function skipReasonLabel(reason: string): string {
  if (reason === "bloqueio") return "dia bloqueado na agenda";
  if (reason === "ocupado") return "horário ocupado";
  if (reason === "fora do expediente") return "fora do expediente";
  return "indisponível";
}

// Formata uma data do ciclo no relógio de São Paulo, ex.: "seg. 14/12, 10:00".
export function formatCycleDate(iso: string): string {
  const d = new Date(iso);
  const day = d.toLocaleDateString("pt-BR", { weekday: "short", day: "2-digit", month: "2-digit", timeZone: "America/Sao_Paulo" });
  const time = d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" });
  return `${day}, ${time}`;
}

// Resume o resultado da criação do ciclo para mostrar na tela.
// Entrada: resposta do banco. Saída: frase principal e uma linha por data pulada.
export function summarizeCycleResult(result: CycleResultDTO): { headline: string; skipped: string[] } {
  const created = result.created.length;
  const headline = created === 1 ? "1 atendimento criado." : `${created} atendimentos criados.`;
  const skipped = result.skipped.map((s) => `${formatCycleDate(s.starts_at)}: ${skipReasonLabel(s.reason)}`);
  return { headline, skipped };
}

// Conta, por ciclo, os atendimentos que ainda vão acontecer e continuam abertos.
// Entrada: atendimentos ligados a ciclos e o instante atual em ISO.
// Saída: objeto cuja chave é o id do ciclo e o valor é a contagem. Ciclos sem nada pela frente ficam com 0.
export function upcomingBySeries(rows: SeriesAppointmentDTO[], nowIso: string): Record<string, number> {
  const now = new Date(nowIso).getTime();
  const counts: Record<string, number> = {};
  for (const row of rows) {
    counts[row.series_id] ??= 0; // todo ciclo aparece, mesmo sem nada pela frente
    const open = row.status === "confirmed" || row.status === "pending_confirmation";
    if (open && new Date(row.starts_at).getTime() > now) counts[row.series_id] += 1;
  }
  return counts;
}

// Traduz o erro da função do banco para uma frase clara para a equipe.
// Entrada: mensagem do banco. Saída: texto para a tela; mensagens desconhecidas viram um aviso genérico.
export function cycleErrorMessage(message: string | undefined): string {
  const known: Record<string, string> = {
    "sem permissão": "Você não tem permissão para agendar ciclos.",
    "cliente não encontrado": "Cliente não encontrado. Recarregue a página.",
    "serviço inválido": "Serviço inválido. Escolha outro.",
    "profissional não atende este serviço": "Este profissional não atende o serviço escolhido.",
    "frequência inválida": "Escolha a frequência.",
    "número de ocorrências inválido": "O número de datas precisa ser de 2 a 52.",
    "horário no passado": "A primeira data precisa ser no futuro.",
    "nenhum horário disponível": "Nenhuma das datas está disponível. Confira o expediente do profissional, os bloqueios e outros atendimentos.",
  };
  return (message && known[message]) || "Não foi possível agendar o ciclo. Tente novamente.";
}
