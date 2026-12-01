// Tipos dos ciclos de atendimentos recorrentes (clientes fixos): o formato que chega do Supabase e o que as telas usam.
// Não contém lógica. Qualquer mudança no formato do banco começa por aqui.

import type { Relation } from "@/dto/agenda.dto";

// Um ciclo como vem da tabela recurring_series, com serviço e profissional já trazidos.
export type SeriesRowDTO = {
  id: string; // identificador do ciclo
  interval_days: number; // 7, 14 ou 28
  occurrences: number; // quantas datas foram pedidas
  first_starts_at: string; // início da primeira data, em ISO
  created_at: string; // quando o ciclo foi criado
  services: Relation<{ name: string }>; // serviço repetido
  employees: Relation<{ display_name: string }>; // profissional que atende
};

// Atendimento ligado a um ciclo, só o necessário para contar o que ainda vem pela frente.
export type SeriesAppointmentDTO = {
  id: string; // identificador do atendimento
  series_id: string; // ciclo a que pertence
  starts_at: string; // início
  status: string; // pending_confirmation, confirmed, completed, cancelled ou no_show
};

// Motivos que o banco devolve quando pula uma data.
export type SkipReason = "bloqueio" | "ocupado" | "fora do expediente";

// Resposta da função app_create_recurring_appointments.
export type CycleResultDTO = {
  series_id: string; // ciclo criado
  created: { id: string; starts_at: string }[]; // atendimentos criados
  skipped: { starts_at: string; reason: SkipReason | string }[]; // datas puladas e o motivo
};

// O que o formulário de novo ciclo envia, antes de virar chamada ao banco.
export type CycleFormDTO = {
  serviceId: string; // serviço escolhido
  employeeId: string; // profissional escolhido
  date: string; // data da primeira vez, AAAA-MM-DD
  time: string; // horário, HH:MM
  intervalDays: string; // "7", "14" ou "28", como o campo entrega
  occurrences: string; // número de datas, como o campo entrega
};

// Dados do formulário já validados e convertidos.
export type CycleInputDTO = {
  serviceId: string;
  employeeId: string;
  startsAt: string; // ISO com fuso de São Paulo
  intervalDays: number;
  occurrences: number;
};
