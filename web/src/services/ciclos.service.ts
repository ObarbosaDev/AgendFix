// Consultas e ações dos ciclos de atendimentos recorrentes no Supabase. As páginas chamam estas funções em vez de falar com o banco direto.
// Cada função devolve { data, error }, como o Supabase, para quem chama decidir o que mostrar.

import type { SupabaseClient } from "@supabase/supabase-js";
import type { CycleInputDTO, CycleResultDTO, SeriesAppointmentDTO, SeriesRowDTO } from "@/dto/ciclos.dto";

// Busca os ciclos de um cliente, do mais recente para o mais antigo.
// Entrada: cliente do Supabase e id do cliente.
// Saída: lista de ciclos com serviço e profissional.
export async function getCustomerSeries(supabase: SupabaseClient, customerId: string) {
  return supabase
    .from("recurring_series")
    .select("id, interval_days, occurrences, first_starts_at, created_at, services(name), employees(display_name)")
    .eq("customer_id", customerId)
    .order("created_at", { ascending: false })
    .returns<SeriesRowDTO[]>();
}

// Busca os atendimentos de um cliente que vieram de algum ciclo.
// Entrada: cliente do Supabase e id do cliente.
// Saída: lista com id, ciclo, início e situação, para contar o que ainda vem pela frente.
export async function getSeriesAppointments(supabase: SupabaseClient, customerId: string) {
  return supabase
    .from("appointments")
    .select("id, series_id, starts_at, status")
    .eq("customer_id", customerId)
    .not("series_id", "is", null)
    .order("starts_at")
    .returns<SeriesAppointmentDTO[]>();
}

// Busca quais profissionais atendem quais serviços, para o formulário oferecer só as combinações válidas.
// Entrada: cliente do Supabase.
// Saída: pares profissional e serviço.
export async function getEmployeeServiceLinks(supabase: SupabaseClient) {
  return supabase
    .from("employee_services")
    .select("employee_id, service_id")
    .returns<{ employee_id: string; service_id: string }[]>();
}

// Cria o ciclo pela função do banco, que confere permissão e checa cada data.
// Entrada: cliente do Supabase, cliente do ciclo e os dados já validados.
// Saída: ciclo criado, atendimentos criados e datas puladas com o motivo.
export async function createCycle(supabase: SupabaseClient, customerId: string, input: CycleInputDTO) {
  const { data, error } = await supabase.rpc("app_create_recurring_appointments", {
    p_customer_id: customerId,
    p_service_id: input.serviceId,
    p_employee_id: input.employeeId,
    p_first_starts_at: input.startsAt,
    p_interval_days: input.intervalDays,
    p_occurrences: input.occurrences,
  });
  // A função devolve um objeto JSON; o Supabase o entrega sem tipo, então fixamos o formato aqui.
  return { data: data as CycleResultDTO | null, error };
}

// Cancela os atendimentos futuros e ainda abertos de um ciclo.
// Entrada: cliente do Supabase e id do ciclo.
// Saída: quantos atendimentos foram cancelados.
export async function cancelCycle(supabase: SupabaseClient, seriesId: string) {
  const { data, error } = await supabase.rpc("app_cancel_recurring_series", { p_series_id: seriesId });
  return { data: data as { cancelled: number } | null, error };
}
