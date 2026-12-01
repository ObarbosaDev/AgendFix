// Tipos dos bloqueios de agenda (folga, feriado, férias): o formato que chega do Supabase e o que as telas usam.
// Não contém lógica. Qualquer mudança no formato do banco começa por aqui.

import type { Relation } from "@/dto/agenda.dto";

// Um bloqueio como vem da tabela availability_exceptions, com o profissional já trazido.
export type ExceptionRowDTO = {
  id: string; // identificador do bloqueio
  starts_at: string; // início, em ISO com fuso
  ends_at: string; // fim, em ISO com fuso
  reason: string | null; // motivo digitado, ex.: "feriado"
  employee_id: string | null; // null = vale para a empresa toda
  employees: Relation<{ display_name: string }>; // profissional bloqueado, quando houver
};

// Um atendimento ativo que cai dentro do período recém-bloqueado.
export type ExceptionConflictDTO = {
  id: string; // identificador do atendimento
  starts_at: string; // início do atendimento
  ends_at: string; // fim do atendimento
  employee_id: string; // profissional do atendimento
};

// Resposta da função app_create_availability_exception.
export type CreateExceptionResultDTO = {
  id: string; // identificador do bloqueio criado
  conflicts: ExceptionConflictDTO[]; // atendimentos ativos dentro do período
};

// O que o formulário de novo bloqueio envia, antes de virar um intervalo.
export type ExceptionFormDTO = {
  employeeId: string; // vazio = empresa toda
  startDate: string; // AAAA-MM-DD
  endDate: string; // AAAA-MM-DD, igual ao início quando o bloqueio é de um dia só
  allDay: boolean; // true = dia inteiro, ignora os horários
  startTime: string; // HH:MM, usado quando allDay é false
  endTime: string; // HH:MM, usado quando allDay é false
  reason: string; // motivo, pode ser vazio
};

// Bloqueios separados para a tela: o que está valendo agora e o que ainda vai começar.
export type GroupedExceptionsDTO = {
  ongoing: ExceptionRowDTO[]; // começou e ainda não terminou
  upcoming: ExceptionRowDTO[]; // começa depois de agora
};
