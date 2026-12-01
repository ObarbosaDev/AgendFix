// Consultas e ações dos pacotes de sessões no Supabase. As páginas chamam estas funções em vez de falar com o banco direto.
// Cada função devolve { data, error }, como o Supabase, para quem chama decidir o que mostrar.

import type { SupabaseClient } from "@supabase/supabase-js";
import type { PackageRowDTO } from "@/dto/pacotes.dto";

// Busca os pacotes de um cliente, do mais recente para o mais antigo.
// Entrada: cliente do Supabase e id do cliente.
// Saída: lista de pacotes com o nome do serviço.
export async function getCustomerPackages(supabase: SupabaseClient, customerId: string) {
  return supabase
    .from("customer_packages")
    .select("id, service_id, total_sessions, used_sessions, price, expires_at, created_at, services(name)")
    .eq("customer_id", customerId)
    .order("created_at", { ascending: false })
    .returns<PackageRowDTO[]>();
}

// Busca os serviços ativos, para escolher o que o pacote cobre.
// Entrada: cliente do Supabase.
// Saída: lista de id, nome e duração, em ordem alfabética.
export async function getServiceOptions(supabase: SupabaseClient) {
  return supabase
    .from("services")
    .select("id, name, duration_minutes")
    .eq("active", true)
    .order("name")
    .returns<{ id: string; name: string; duration_minutes: number }[]>();
}

// Cadastra um pacote pela função do banco, que confere permissão, cliente, serviço e limites.
// Entrada: cliente do Supabase, cliente do pacote, serviço, sessões, preço e validade.
// Saída: id do pacote criado.
export async function createPackage(
  supabase: SupabaseClient,
  input: { customerId: string; serviceId: string; sessions: number; price: number | null; expiresAt: string | null },
) {
  const { data, error } = await supabase.rpc("app_create_package", {
    p_customer_id: input.customerId,
    p_service_id: input.serviceId,
    p_sessions: input.sessions,
    p_price: input.price,
    p_expires_at: input.expiresAt,
  });
  // A função devolve um objeto JSON; o Supabase o entrega sem tipo, então fixamos o formato aqui.
  return { data: data as { id: string } | null, error };
}

// Apaga um pacote que ainda não foi usado (cadastro errado). O banco recusa pacote com sessão consumida.
// Entrada: cliente e id do pacote.
// Saída: linhas apagadas; vazio quando o banco não permitiu.
export async function deleteUnusedPackage(supabase: SupabaseClient, id: string) {
  return supabase.from("customer_packages").delete().eq("id", id).select("id");
}
