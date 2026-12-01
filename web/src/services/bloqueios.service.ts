// Consultas e ações dos bloqueios de agenda no Supabase. As páginas chamam estas funções em vez de falar com o banco direto.
// Cada função devolve { data, error }, como o Supabase, para quem chama decidir o que mostrar.

import type { SupabaseClient } from "@supabase/supabase-js";
import type { CreateExceptionResultDTO, ExceptionRowDTO } from "@/dto/bloqueios.dto";

// Busca os bloqueios que ainda não terminaram, do mais próximo para o mais distante.
// Entrada: cliente do Supabase e o instante atual em ISO.
// Saída: lista de bloqueios com o nome do profissional.
export async function getActiveExceptions(supabase: SupabaseClient, nowIso: string) {
  return supabase
    .from("availability_exceptions")
    .select("id, starts_at, ends_at, reason, employee_id, employees(display_name)")
    .gt("ends_at", nowIso) // ignora bloqueios que já terminaram
    .order("starts_at")
    .returns<ExceptionRowDTO[]>();
}

// Busca os profissionais ativos, para escolher a quem o bloqueio se aplica.
// Entrada: cliente do Supabase.
// Saída: lista de id e nome, em ordem alfabética.
export async function getEmployeeOptions(supabase: SupabaseClient) {
  return supabase
    .from("employees")
    .select("id, display_name")
    .eq("active", true)
    .order("display_name")
    .returns<{ id: string; display_name: string }[]>();
}

// Busca os bloqueios que tocam um intervalo, para a agenda marcar os horários bloqueados.
// Entrada: cliente, início e fim do intervalo em ISO.
// Saída: bloqueios que se sobrepõem ao intervalo.
export async function getExceptionsInRange(
  supabase: SupabaseClient,
  range: { start: string; end: string },
) {
  return supabase
    .from("availability_exceptions")
    .select("id, starts_at, ends_at, reason, employee_id, employees(display_name)")
    .lt("starts_at", range.end) // começa antes do fim do intervalo
    .gt("ends_at", range.start) // e termina depois do início
    .order("starts_at")
    .returns<ExceptionRowDTO[]>();
}

// Cria um bloqueio pela função do banco, que confere permissão e devolve os atendimentos atingidos.
// Entrada: cliente, empresa, profissional (null = empresa toda), período e motivo.
// Saída: id do bloqueio e lista de atendimentos ativos dentro do período.
export async function createException(
  supabase: SupabaseClient,
  input: { companyId: string; employeeId: string | null; startsAt: string; endsAt: string; reason: string | null },
) {
  const { data, error } = await supabase.rpc("app_create_availability_exception", {
    p_company_id: input.companyId,
    p_employee_id: input.employeeId,
    p_starts_at: input.startsAt,
    p_ends_at: input.endsAt,
    p_reason: input.reason,
  });
  // A função devolve um objeto JSON; o Supabase o entrega sem tipo, então fixamos o formato aqui.
  return { data: data as CreateExceptionResultDTO | null, error };
}

// Remove um bloqueio. A permissão (só dono e administrador) é conferida pelo banco.
// Entrada: cliente e id do bloqueio.
// Saída: { error } do Supabase.
export async function deleteException(supabase: SupabaseClient, id: string) {
  return supabase.from("availability_exceptions").delete().eq("id", id);
}
