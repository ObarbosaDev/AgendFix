// Funções puras dos pacotes de sessões. Não acessam banco nem rede,
// então são fáceis de testar (ver pacotes.mapper.test.ts ao lado).

import type { PackageFormDTO, PackageInputDTO, PackageRowDTO, PackageStatus } from "@/dto/pacotes.dto";

// Resultado de validar o formulário: ou os dados prontos, ou a mensagem do que está errado.
export type PackageValidation = { ok: true; value: PackageInputDTO } | { ok: false; error: string };

// Quantas sessões ainda restam no pacote.
export function remainingSessions(pkg: Pick<PackageRowDTO, "total_sessions" | "used_sessions">): number {
  return Math.max(pkg.total_sessions - pkg.used_sessions, 0);
}

// Diz em que situação o pacote está hoje.
// Esgotado vale mais que vencido: sem saldo, a validade não importa mais.
// Entrada: pacote e a data de hoje (AAAA-MM-DD). Saída: "active", "exhausted" ou "expired".
export function packageStatus(pkg: PackageRowDTO, today: string): PackageStatus {
  if (remainingSessions(pkg) === 0) return "exhausted";
  if (pkg.expires_at !== null && pkg.expires_at < today) return "expired";
  return "active";
}

// Texto da situação do pacote.
export const PACKAGE_STATUS_LABEL: Record<PackageStatus, string> = {
  active: "Ativo",
  exhausted: "Esgotado",
  expired: "Vencido",
};

// Escreve o uso do pacote, ex.: "3 de 8 sessões usadas".
export function formatPackageUsage(pkg: Pick<PackageRowDTO, "total_sessions" | "used_sessions">): string {
  return `${pkg.used_sessions} de ${pkg.total_sessions} ${pkg.total_sessions === 1 ? "sessão usada" : "sessões usadas"}`;
}

// Escreve a validade do pacote, ex.: "Válido até 31/12/2026" ou "Sem validade".
export function formatPackageExpiry(expiresAt: string | null): string {
  if (expiresAt === null) return "Sem validade";
  const [year, month, day] = expiresAt.split("-");
  return `Válido até ${day}/${month}/${year}`;
}

// Soma as sessões que o cliente ainda pode usar, só dos pacotes ativos.
// Entrada: pacotes do cliente e a data de hoje. Saída: total de sessões disponíveis.
export function availableSessions(packages: PackageRowDTO[], today: string): number {
  return packages
    .filter((p) => packageStatus(p, today) === "active")
    .reduce((sum, p) => sum + remainingSessions(p), 0);
}

// Valida o formulário e converte os campos para o que o banco espera.
// Regras: serviço escolhido, 1 a 200 sessões inteiras, preço não negativo (aceita vírgula) e validade de hoje em diante.
// Entrada: campos do formulário e a data de hoje. Saída: dados prontos ou a mensagem de erro.
export function validatePackageForm(form: PackageFormDTO, today: string): PackageValidation {
  if (!form.serviceId) return { ok: false, error: "Escolha o serviço do pacote." };

  const sessions = Number(form.sessions);
  if (!Number.isInteger(sessions) || sessions < 1 || sessions > 200) {
    return { ok: false, error: "O número de sessões precisa ser de 1 a 200." };
  }

  // Aceita vírgula como separador decimal. Campo vazio significa preço não informado.
  const priceRaw = form.price.replace(",", ".").trim();
  const price = priceRaw === "" ? null : Number(priceRaw);
  if (price !== null && (Number.isNaN(price) || price < 0)) return { ok: false, error: "Preço inválido." };

  const expiresAt = form.expiresAt.trim() === "" ? null : form.expiresAt.trim();
  if (expiresAt !== null && expiresAt < today) return { ok: false, error: "A validade não pode ser uma data passada." };

  return { ok: true, value: { serviceId: form.serviceId, sessions, price, expiresAt } };
}

// Traduz o erro da função do banco para uma frase clara para a equipe.
// Entrada: mensagem do banco. Saída: texto para a tela; mensagens desconhecidas viram um aviso genérico.
export function packageErrorMessage(message: string | undefined): string {
  const known: Record<string, string> = {
    "sem permissão": "Você não tem permissão para cadastrar pacotes.",
    "cliente não encontrado": "Cliente não encontrado. Recarregue a página.",
    "serviço inválido": "Serviço inválido. Escolha outro.",
    "número de sessões inválido": "O número de sessões precisa ser de 1 a 200.",
    "preço inválido": "Preço inválido.",
    "validade no passado": "A validade não pode ser uma data passada.",
  };
  return (message && known[message]) || "Não foi possível cadastrar o pacote. Tente novamente.";
}
