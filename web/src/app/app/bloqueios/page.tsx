// Página de bloqueios da agenda: folgas, feriados e férias, de um profissional ou da empresa toda.
// Só dono e administrador criam e removem; os outros papéis apenas veem a lista.
// As consultas ficam em services e a organização dos dados em mappers.

import { CalendarOff } from "lucide-react";
import { DeleteException } from "@/components/app/actions/delete-exception";
import { ExceptionForm } from "@/components/app/forms/exception-form";
import { getCurrentCompany } from "@/lib/company";
import { exceptionScope, formatExceptionPeriod, groupExceptions } from "@/mappers/bloqueios.mapper";
import { getActiveExceptions, getEmployeeOptions } from "@/services/bloqueios.service";
import type { ExceptionRowDTO } from "@/dto/bloqueios.dto";

// Desenha uma lista de bloqueios com título. Não desenha nada se a lista estiver vazia.
// Entrada: título, bloqueios e se o usuário pode remover.
// Saída: seção com um cartão por bloqueio.
function ExceptionList({ title, rows, canManage }: { title: string; rows: ExceptionRowDTO[]; canManage: boolean }) {
  if (rows.length === 0) return null;
  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-sm font-medium uppercase tracking-[0.16em] text-muted-foreground">{title}</h2>
      <ul className="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-background">
        {rows.map((row) => (
          <li key={row.id} className="flex flex-wrap items-center justify-between gap-4 p-5">
            <div className="min-w-0">
              <p className="font-medium">{formatExceptionPeriod(row.starts_at, row.ends_at)}</p>
              <p className="mt-1 text-sm text-muted-foreground">
                {exceptionScope(row)}
                {row.reason ? ` · ${row.reason}` : ""}
              </p>
            </div>
            {canManage && <DeleteException exceptionId={row.id} />}
          </li>
        ))}
      </ul>
    </section>
  );
}

// Entrada: nada além da sessão do usuário.
// Saída: formulário (para dono e administrador) e as listas de bloqueios em vigor e futuros.
export default async function BloqueiosPage() {
  const { supabase, company, role } = await getCurrentCompany();
  const canManage = role === "owner" || role === "admin"; // só dono e admin alteram

  const [{ data: rows, error: loadError }, { data: employees }] = await Promise.all([
    getActiveExceptions(supabase, new Date().toISOString()),
    getEmployeeOptions(supabase),
  ]);

  const { ongoing, upcoming } = groupExceptions(rows ?? [], new Date().toISOString());

  return (
    <div className="flex flex-col gap-8">
      <header>
        <h1 className="font-display text-5xl tracking-tight">Bloqueios</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Folgas, feriados e férias. Nesses períodos o cliente não consegue agendar.
        </p>
      </header>

      {canManage ? (
        <ExceptionForm companyId={company.id} employees={employees ?? []} />
      ) : (
        <p className="rounded-2xl border border-border p-4 text-sm text-muted-foreground">
          Somente o dono ou administrador cria e remove bloqueios.
        </p>
      )}

      {loadError ? (
        <p role="alert" className="rounded-2xl border border-destructive/40 p-4 text-sm text-destructive">
          Não foi possível carregar os bloqueios. Recarregue a página.
        </p>
      ) : ongoing.length === 0 && upcoming.length === 0 ? (
        <div className="flex flex-col items-center gap-2 rounded-2xl border border-dashed border-border p-10 text-center text-sm text-muted-foreground">
          <CalendarOff className="h-5 w-5" aria-hidden />
          Nenhum bloqueio ativo. A agenda está aberta em todos os horários de expediente.
        </div>
      ) : (
        <>
          <ExceptionList title="Valendo agora" rows={ongoing} canManage={canManage} />
          <ExceptionList title="Próximos" rows={upcoming} canManage={canManage} />
        </>
      )}
    </div>
  );
}
