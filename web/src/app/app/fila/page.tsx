// Página da fila de espera: quem pediu para ser avisado quando um horário vagar.
// Dono, administrador e equipe contatam e removem; o leitor só consulta.
// As consultas ficam em services e a organização dos dados em mappers.

import { BellRing, MessageCircle } from "lucide-react";
import { RemoveWaitlistEntry } from "@/components/app/actions/remove-waitlist-entry";
import { getCurrentCompany, todayInSaoPaulo } from "@/lib/company";
import { first } from "@/mappers/agenda.mapper";
import { formatPhone, formatWantedDate, groupWaitlist, waitlistWhatsappLink } from "@/mappers/fila.mapper";
import { getWaitlist } from "@/services/fila.service";
import type { WaitlistRowDTO } from "@/dto/fila.dto";

// Desenha uma lista da fila com título. Não desenha nada se a lista estiver vazia.
// Entrada: título, descrição, pessoas, nome da empresa, se pode alterar e se o ramo é sigiloso.
// Saída: seção com um cartão por pessoa.
function WaitlistSection({
  title,
  hint,
  rows,
  companyName,
  canEdit,
  sensitive,
}: {
  title: string;
  hint: string;
  rows: WaitlistRowDTO[];
  companyName: string;
  canEdit: boolean;
  sensitive: boolean;
}) {
  if (rows.length === 0) return null;
  return (
    <section className="flex flex-col gap-3">
      <div>
        <h2 className="text-sm font-medium uppercase tracking-[0.16em] text-muted-foreground">
          {title} · {rows.length}
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">{hint}</p>
      </div>
      <ul className="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-background">
        {rows.map((row) => {
          const service = first(row.services);
          const employee = first(row.employees);
          return (
            <li key={row.id} className="grid gap-4 p-5 md:grid-cols-[130px_1fr_auto] md:items-center">
              <p className="font-display text-2xl capitalize tabular-nums">{formatWantedDate(row.wanted_date)}</p>
              <div className="min-w-0">
                <p className="truncate font-medium">{row.customer_name}</p>
                <p className="truncate text-sm text-muted-foreground">
                  {sensitive ? "Atendimento" : service?.name} · {employee?.display_name ?? "Qualquer profissional"} · {formatPhone(row.phone)}
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  Entrou em {new Date(row.created_at).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", timeZone: "America/Sao_Paulo" })}
                </p>
              </div>
              <div className="flex flex-col items-start gap-2 md:items-end">
                <a
                  href={waitlistWhatsappLink(row.customer_name, row.phone, row.wanted_date, companyName)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex h-9 items-center gap-1.5 rounded-full bg-foreground px-4 text-xs font-medium text-background transition-opacity hover:opacity-90"
                >
                  <MessageCircle className="h-3.5 w-3.5" aria-hidden />
                  Avisar no WhatsApp
                </a>
                {canEdit && <RemoveWaitlistEntry entryId={row.id} />}
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

// Entrada: nada além da sessão do usuário.
// Saída: as listas de quem aguarda e de quem já foi avisado.
export default async function FilaPage() {
  const { supabase, company, role } = await getCurrentCompany();
  const canEdit = role !== "viewer"; // leitor só consulta
  // Em advocacia e clínica, o serviço não aparece (sigilo), como na agenda.
  const sensitive = company.segment === "advocacia" || company.segment === "clinica";

  const { data: rows, error: loadError } = await getWaitlist(supabase, todayInSaoPaulo());
  const { waiting, notified } = groupWaitlist(rows ?? []);

  return (
    <div className="flex flex-col gap-8">
      <header>
        <h1 className="font-display text-5xl tracking-tight">Fila de espera</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Clientes que pediram aviso quando um horário vagar. Quando um atendimento é cancelado, as três pessoas mais antigas daquele dia
          aparecem como avisadas.
        </p>
      </header>

      {loadError ? (
        <p role="alert" className="rounded-2xl border border-destructive/40 p-4 text-sm text-destructive">
          Não foi possível carregar a fila. Recarregue a página.
        </p>
      ) : waiting.length === 0 && notified.length === 0 ? (
        <div className="flex flex-col items-center gap-2 rounded-2xl border border-dashed border-border p-10 text-center text-sm text-muted-foreground">
          <BellRing className="h-5 w-5" aria-hidden />
          Ninguém na fila. Quando um dia lotar, o cliente poderá pedir aviso pela página de agendamento.
        </div>
      ) : (
        <>
          <WaitlistSection
            title="Já avisados"
            hint="Um horário vagou para estas pessoas. Chame no WhatsApp e, depois de agendar, remova da fila."
            rows={notified}
            companyName={company.name}
            canEdit={canEdit}
            sensitive={sensitive}
          />
          <WaitlistSection
            title="Aguardando"
            hint="Ainda sem horário. A mais antiga de cada dia é avisada primeiro."
            rows={waiting}
            companyName={company.name}
            canEdit={canEdit}
            sensitive={sensitive}
          />
        </>
      )}
    </div>
  );
}
