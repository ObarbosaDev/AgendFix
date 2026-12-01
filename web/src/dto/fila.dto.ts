// Tipos da fila de espera: o formato que chega do Supabase e o que as telas usam.
// Não contém lógica. Qualquer mudança no formato do banco começa por aqui.

import type { Relation } from "@/dto/agenda.dto";

// Uma pessoa na fila, como vem da tabela waitlist_entries, com serviço e profissional já trazidos.
export type WaitlistRowDTO = {
  id: string; // identificador da entrada
  wanted_date: string; // dia desejado, AAAA-MM-DD
  customer_name: string; // nome informado
  phone: string; // telefone com +55 e só dígitos
  email: string | null; // e-mail opcional
  status: string; // waiting (aguardando) ou notified (já avisado)
  created_at: string; // quando entrou na fila, em ISO
  notified_at: string | null; // quando o aviso foi registrado
  employee_id: string | null; // null = aceita qualquer profissional
  services: Relation<{ name: string }>; // serviço desejado
  employees: Relation<{ display_name: string }>; // profissional preferido, quando houver
};

// Resposta da função public_join_waitlist.
export type JoinWaitlistResultDTO = {
  token: string; // permite sair da fila sem login
  wanted_date: string; // dia desejado
};

// Fila separada para a tela: quem ainda espera e quem já foi avisado.
export type GroupedWaitlistDTO = {
  waiting: WaitlistRowDTO[]; // aguardando uma vaga
  notified: WaitlistRowDTO[]; // já avisados, esperando o contato ou o agendamento
};
