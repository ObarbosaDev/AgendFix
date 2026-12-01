// Tipos dos pacotes de sessões: o formato que chega do Supabase e o que as telas usam.
// Não contém lógica. Qualquer mudança no formato do banco começa por aqui.

import type { Relation } from "@/dto/agenda.dto";

// Um pacote como vem da tabela customer_packages, com o serviço já trazido.
export type PackageRowDTO = {
  id: string; // identificador do pacote
  service_id: string; // serviço que o pacote cobre
  total_sessions: number; // sessões compradas
  used_sessions: number; // sessões já consumidas
  price: number | null; // valor cobrado pelo pacote; null = não informado
  expires_at: string | null; // última data de uso, AAAA-MM-DD; null = sem validade
  created_at: string; // quando foi cadastrado, em ISO
  services: Relation<{ name: string }>; // serviço do pacote
};

// Situação de um pacote hoje.
export type PackageStatus = "active" | "exhausted" | "expired";

// O que o formulário de novo pacote envia, antes de virar chamada ao banco.
export type PackageFormDTO = {
  serviceId: string; // serviço escolhido
  sessions: string; // número de sessões, como o campo entrega
  price: string; // preço digitado, pode ser vazio e aceitar vírgula
  expiresAt: string; // validade AAAA-MM-DD, pode ser vazia
};

// Dados do formulário já validados e convertidos.
export type PackageInputDTO = {
  serviceId: string;
  sessions: number;
  price: number | null;
  expiresAt: string | null;
};
