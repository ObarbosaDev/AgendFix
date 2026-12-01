// Funções puras dos bloqueios de agenda. Não acessam banco nem rede,
// então são fáceis de testar (ver bloqueios.mapper.test.ts ao lado).

import type { ExceptionFormDTO, ExceptionRowDTO, GroupedExceptionsDTO } from "@/dto/bloqueios.dto";

// O Brasil não usa horário de verão desde 2019, então São Paulo é sempre UTC-03:00.
const SAO_PAULO_OFFSET = "-03:00";

// Resultado de montar o intervalo: ou o período pronto, ou a mensagem do que está errado.
export type RangeResult = { ok: true; startsAt: string; endsAt: string } | { ok: false; error: string };

// Soma dias a uma data AAAA-MM-DD e devolve outra AAAA-MM-DD, sem depender do fuso da máquina.
function addDays(date: string, days: number): string {
  const d = new Date(`${date}T12:00:00Z`); // meio-dia UTC evita virar de dia por causa do fuso
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

// Transforma o formulário em um intervalo ISO de São Paulo.
// Dia inteiro vai de 00:00 do primeiro dia até 00:00 do dia seguinte ao último.
// Entrada: dados do formulário.
// Saída: { ok: true, startsAt, endsAt } ou { ok: false, error } com a mensagem para o usuário.
export function buildExceptionRange(form: ExceptionFormDTO): RangeResult {
  if (!form.startDate) return { ok: false, error: "Informe a data de início." };
  const endDate = form.endDate || form.startDate; // sem data final, vale um dia só
  if (endDate < form.startDate) return { ok: false, error: "A data final não pode ser antes da inicial." };

  if (form.allDay) {
    return {
      ok: true,
      startsAt: `${form.startDate}T00:00:00${SAO_PAULO_OFFSET}`,
      endsAt: `${addDays(endDate, 1)}T00:00:00${SAO_PAULO_OFFSET}`,
    };
  }

  if (!form.startTime || !form.endTime) return { ok: false, error: "Informe o horário de início e de fim." };
  const startsAt = `${form.startDate}T${form.startTime}:00${SAO_PAULO_OFFSET}`;
  const endsAt = `${endDate}T${form.endTime}:00${SAO_PAULO_OFFSET}`;
  if (endsAt <= startsAt) return { ok: false, error: "O fim precisa ser depois do início." };
  return { ok: true, startsAt, endsAt };
}

// Formata um instante como dia e mês de São Paulo, ex.: "16/11".
function shortDate(iso: string): string {
  return new Date(iso).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit" });
}

// Formata um instante como hora e minuto de São Paulo, ex.: "09:30".
function shortTime(iso: string): string {
  return new Date(iso).toLocaleTimeString("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" });
}

// Descreve o período de um bloqueio em texto curto.
// Exemplos: "16/11, dia inteiro" · "16/11 a 20/11, dia inteiro" · "16/11, 09:00 às 12:00".
// Entrada: início e fim em ISO.
// Saída: texto pronto para a tela.
export function formatExceptionPeriod(startsAt: string, endsAt: string): string {
  const startTime = shortTime(startsAt);
  const endTime = shortTime(endsAt);
  const lastInstant = new Date(new Date(endsAt).getTime() - 1).toISOString(); // 1 ms antes do fim cai no último dia

  // Começa e termina à meia-noite: é bloqueio de dias inteiros.
  if (startTime === "00:00" && endTime === "00:00") {
    const first = shortDate(startsAt);
    const last = shortDate(lastInstant);
    return first === last ? `${first}, dia inteiro` : `${first} a ${last}, dia inteiro`;
  }

  if (shortDate(startsAt) === shortDate(endsAt)) return `${shortDate(startsAt)}, ${startTime} às ${endTime}`;
  return `${shortDate(startsAt)} ${startTime} a ${shortDate(endsAt)} ${endTime}`;
}

// Diz a quem o bloqueio se aplica.
// Entrada: um bloqueio.
// Saída: o nome do profissional, ou "Empresa toda".
export function exceptionScope(row: ExceptionRowDTO): string {
  const emp = Array.isArray(row.employees) ? row.employees[0] : row.employees;
  if (row.employee_id === null) return "Empresa toda";
  return emp?.display_name ?? "Profissional removido";
}

// Separa os bloqueios entre os que estão valendo agora e os que ainda vão começar.
// Entrada: lista de bloqueios e o instante atual em ISO.
// Saída: { ongoing, upcoming }, cada lista ordenada pelo início. Bloqueios já encerrados ficam de fora.
export function groupExceptions(rows: ExceptionRowDTO[], nowIso: string): GroupedExceptionsDTO {
  const now = new Date(nowIso).getTime();
  const alive = rows.filter((r) => new Date(r.ends_at).getTime() > now); // descarta o que já terminou
  const byStart = (a: ExceptionRowDTO, b: ExceptionRowDTO) =>
    new Date(a.starts_at).getTime() - new Date(b.starts_at).getTime();
  return {
    ongoing: alive.filter((r) => new Date(r.starts_at).getTime() <= now).sort(byStart),
    upcoming: alive.filter((r) => new Date(r.starts_at).getTime() > now).sort(byStart),
  };
}

// Escreve o aviso mostrado depois de criar um bloqueio que atravessa atendimentos já marcados.
// Entrada: quantos atendimentos foram atingidos.
// Saída: texto no singular ou no plural; vazio quando não há nenhum.
export function conflictsMessage(count: number): string {
  if (count === 0) return "";
  if (count === 1) return "Há 1 atendimento marcado nesse período. Remarque ou cancele na agenda.";
  return `Há ${count} atendimentos marcados nesse período. Remarque ou cancele na agenda.`;
}
