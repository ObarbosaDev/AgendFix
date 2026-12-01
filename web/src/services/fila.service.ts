// Consultas e ações da fila de espera no Supabase. As páginas chamam estas funções em vez de falar com o banco direto.
// Cada função devolve { data, error }, como o Supabase, para quem chama decidir o que mostrar.

import type { SupabaseClient } from "@supabase/supabase-js";
import type { JoinWaitlistResultDTO, WaitlistRowDTO } from "@/dto/fila.dto";

// Busca a fila dos dias de hoje em diante, do dia mais próximo para o mais distante.
// Entrada: cliente do Supabase e a data de hoje em AAAA-MM-DD.
// Saída: lista de pessoas com o serviço e o profissional desejados.
export async function getWaitlist(supabase: SupabaseClient, today: string) {
  return supabase
    .from("waitlist_entries")
    .select("id, wanted_date, customer_name, phone, email, status, created_at, notified_at, employee_id, services(name), employees(display_name)")
    .gte("wanted_date", today) // dias que já passaram não interessam mais
    .order("wanted_date")
    .order("created_at") // dentro do dia, quem entrou primeiro aparece primeiro
    .returns<WaitlistRowDTO[]>();
}

// Remove uma pessoa da fila (já foi atendida ou desistiu). A permissão é conferida pelo banco.
// Entrada: cliente e id da entrada.
// Saída: { error } do Supabase.
export async function deleteWaitlistEntry(supabase: SupabaseClient, id: string) {
  return supabase.from("waitlist_entries").delete().eq("id", id);
}

// Entra na fila pela função pública do banco, sem login.
// Entrada: cliente, endereço da empresa, serviço, profissional (null = qualquer), dia e dados do cliente.
// Saída: token para sair da fila e o dia desejado.
export async function joinWaitlist(
  supabase: SupabaseClient,
  input: {
    slug: string;
    serviceId: string;
    employeeId: string | null;
    date: string;
    name: string;
    phone: string;
    email: string | null;
  },
) {
  const { data, error } = await supabase.rpc("public_join_waitlist", {
    p_slug: input.slug,
    p_service_id: input.serviceId,
    p_employee_id: input.employeeId,
    p_date: input.date,
    p_name: input.name,
    p_phone: input.phone,
    p_email: input.email,
  });
  // A função devolve um objeto JSON; o Supabase o entrega sem tipo, então fixamos o formato aqui.
  return { data: data as JoinWaitlistResultDTO | null, error };
}
