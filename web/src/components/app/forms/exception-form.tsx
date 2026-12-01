// Formulário para bloquear a agenda: folga, feriado ou férias, de um profissional ou da empresa toda.
// Monta o intervalo pelo mapper, chama a função do banco e avisa se há atendimentos marcados no período.
"use client";

import Link from "next/link"; // link para a agenda do primeiro dia atingido
import { useRouter } from "next/navigation"; // atualiza a lista depois de gravar
import { useState, useTransition } from "react"; // estado e transição de envio
import { CalendarOff, Loader2 } from "lucide-react"; // ícones
import { Button } from "@/components/ui/button"; // botão padrão
import { Input } from "@/components/ui/input"; // campo padrão
import { Label } from "@/components/ui/label"; // rótulo padrão
import { useToast } from "@/components/ui/toast"; // aviso de sucesso ou erro
import { createClient } from "@/lib/supabase/client"; // cliente do navegador
import { buildExceptionRange, conflictsMessage } from "@/mappers/bloqueios.mapper"; // regras puras do formulário
import { createException } from "@/services/bloqueios.service"; // chamada à função do banco

// Entrada: id da empresa e a lista de profissionais ativos.
// Saída: formulário de bloqueio. Limpa os campos e atualiza a lista depois de salvar.
export function ExceptionForm({
  companyId,
  employees,
}: {
  companyId: string;
  employees: { id: string; display_name: string }[];
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition(); // true enquanto grava
  const [allDay, setAllDay] = useState(true); // dia inteiro é o caso mais comum (feriado, folga)
  const [error, setError] = useState<string | null>(null);
  const [warning, setWarning] = useState<{ message: string; date: string } | null>(null); // atendimentos atingidos
  const { notify } = useToast();

  // Valida, cria o bloqueio e mostra o aviso quando há atendimentos marcados dentro do período.
  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget; // guarda o formulário para limpar depois
    const data = new FormData(form);
    const employeeId = String(data.get("employee") ?? "");

    setError(null);
    setWarning(null);

    const range = buildExceptionRange({
      employeeId,
      startDate: String(data.get("startDate") ?? ""),
      endDate: String(data.get("endDate") ?? ""),
      allDay,
      startTime: String(data.get("startTime") ?? ""),
      endTime: String(data.get("endTime") ?? ""),
      reason: String(data.get("reason") ?? ""),
    });
    if (!range.ok) return setError(range.error);

    startTransition(async () => {
      const supabase = createClient();
      const { data: result, error: rpcError } = await createException(supabase, {
        companyId,
        employeeId: employeeId || null, // vazio = empresa toda
        startsAt: range.startsAt,
        endsAt: range.endsAt,
        reason: String(data.get("reason") ?? "").trim() || null,
      });
      if (rpcError || !result) {
        setError(rpcError?.message === "sem permissão" ? "Só o dono ou administrador bloqueia a agenda." : "Não foi possível bloquear o período.");
        notify("Não foi possível bloquear.", "error");
        return;
      }

      notify("Período bloqueado");
      form.reset(); // limpa os campos
      setAllDay(true);
      // Avisa dos atendimentos já marcados e leva para o dia do primeiro deles.
      if (result.conflicts.length > 0) {
        const firstDay = new Date(result.conflicts[0].starts_at).toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
        setWarning({ message: conflictsMessage(result.conflicts.length), date: firstDay });
      }
      router.refresh(); // mostra o bloqueio na lista
    });
  }

  return (
    <form onSubmit={handleSubmit} className="grid gap-4 rounded-2xl border border-border bg-background p-6 md:grid-cols-4 md:items-end">
      <div className="flex flex-col gap-2 md:col-span-2">
        <Label htmlFor="exception-employee">Quem fica indisponível</Label>
        <select
          id="exception-employee"
          name="employee"
          defaultValue=""
          className="h-10 rounded-md border border-input bg-background px-3 text-sm"
        >
          <option value="">Empresa toda</option>
          {employees.map((employee) => (
            <option key={employee.id} value={employee.id}>
              {employee.display_name}
            </option>
          ))}
        </select>
      </div>
      <div className="flex flex-col gap-2 md:col-span-2">
        <Label htmlFor="exception-reason">Motivo (opcional)</Label>
        <Input id="exception-reason" name="reason" maxLength={120} placeholder="Feriado, férias, consulta médica" />
      </div>

      <div className="flex flex-col gap-2">
        <Label htmlFor="exception-start-date">De</Label>
        <Input id="exception-start-date" name="startDate" type="date" required />
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor="exception-end-date">Até (opcional)</Label>
        <Input id="exception-end-date" name="endDate" type="date" />
      </div>

      <label className="flex h-10 items-center gap-2 text-sm md:col-span-2">
        <input type="checkbox" checked={allDay} onChange={(e) => setAllDay(e.target.checked)} className="h-4 w-4 accent-[var(--accent)]" />
        Dia inteiro
      </label>

      {/* Horários só aparecem quando o bloqueio não é de dia inteiro. */}
      {!allDay && (
        <>
          <div className="flex flex-col gap-2">
            <Label htmlFor="exception-start-time">Início</Label>
            <Input id="exception-start-time" name="startTime" type="time" defaultValue="09:00" />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="exception-end-time">Fim</Label>
            <Input id="exception-end-time" name="endTime" type="time" defaultValue="12:00" />
          </div>
        </>
      )}

      <div className="md:col-span-4">
        <Button type="submit" disabled={pending} className="h-10 rounded-full bg-accent px-5 text-accent-foreground hover:bg-accent/90">
          {pending ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <CalendarOff className="h-4 w-4" aria-hidden />}
          Bloquear período
        </Button>
      </div>

      {error && <p role="alert" className="text-sm text-destructive md:col-span-4">{error}</p>}
      {warning && (
        <p role="status" className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-sm md:col-span-4">
          {warning.message}{" "}
          <Link href={`/app/agenda?data=${warning.date}`} className="font-medium underline underline-offset-2">
            Abrir a agenda
          </Link>
        </p>
      )}
    </form>
  );
}
