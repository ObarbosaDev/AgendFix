// Formulário para agendar um ciclo de atendimentos recorrentes (cliente fixo): serviço, profissional,
// primeira data e horário, frequência e quantas datas. Mostra o que foi criado e o que foi pulado, com o motivo.
"use client";

import { useRouter } from "next/navigation"; // atualiza a página depois de gravar
import { useState, useTransition } from "react"; // estado e transição de envio
import { CalendarClock, Loader2 } from "lucide-react"; // ícones
import { Button } from "@/components/ui/button"; // botão padrão
import { Input } from "@/components/ui/input"; // campo padrão
import { Label } from "@/components/ui/label"; // rótulo padrão
import { useToast } from "@/components/ui/toast"; // aviso de sucesso ou erro
import { createClient } from "@/lib/supabase/client"; // cliente do navegador
import { cycleErrorMessage, employeesForService, intervalLabel, summarizeCycleResult, validateCycleForm } from "@/mappers/ciclos.mapper"; // regras puras
import { createCycle } from "@/services/ciclos.service"; // chamada à função do banco

// Entrada: id do cliente, serviços ativos, profissionais ativos e os pares profissional e serviço.
// Saída: formulário de ciclo e, depois de enviar, o resumo do que foi criado e pulado.
export function CycleForm({
  customerId,
  services,
  employees,
  links,
}: {
  customerId: string;
  services: { id: string; name: string }[];
  employees: { id: string; display_name: string }[];
  links: { employee_id: string; service_id: string }[];
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition(); // true enquanto grava
  const [serviceId, setServiceId] = useState(""); // serviço escolhido, para filtrar os profissionais
  const [error, setError] = useState<string | null>(null);
  const [summary, setSummary] = useState<{ headline: string; skipped: string[] } | null>(null); // resultado do envio
  const { notify } = useToast();

  // Só oferece os profissionais que atendem o serviço escolhido.
  const available = serviceId ? employeesForService(employees, links, serviceId) : [];

  // Valida os campos e cria o ciclo. O banco repete todas as regras e checa cada data.
  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget; // guarda o formulário para limpar depois
    const data = new FormData(form);

    setError(null);
    setSummary(null);
    const checked = validateCycleForm(
      {
        serviceId,
        employeeId: String(data.get("employee") ?? ""),
        date: String(data.get("date") ?? ""),
        time: String(data.get("time") ?? ""),
        intervalDays: String(data.get("interval") ?? ""),
        occurrences: String(data.get("occurrences") ?? ""),
      },
      new Date().toISOString(),
    );
    if (!checked.ok) return setError(checked.error);

    startTransition(async () => {
      const { data: result, error: rpcError } = await createCycle(createClient(), customerId, checked.value);
      if (rpcError || !result) {
        setError(cycleErrorMessage(rpcError?.message));
        notify("Não foi possível agendar o ciclo.", "error");
        return;
      }
      notify("Ciclo agendado");
      setSummary(summarizeCycleResult(result));
      form.reset(); // limpa os campos
      setServiceId("");
      router.refresh(); // mostra o ciclo novo e os atendimentos na lista
    });
  }

  if (services.length === 0 || employees.length === 0) {
    return <p className="text-sm text-muted-foreground">Cadastre ao menos um serviço e um profissional para agendar ciclos.</p>;
  }

  return (
    <form onSubmit={handleSubmit} className="grid gap-4 rounded-2xl border border-border bg-background p-6 md:grid-cols-3 md:items-end">
      <div className="flex flex-col gap-2">
        <Label htmlFor="cycle-service">Serviço</Label>
        <select
          id="cycle-service"
          value={serviceId}
          onChange={(e) => setServiceId(e.target.value)}
          className="h-10 rounded-md border border-input bg-background px-3 text-sm"
        >
          <option value="" disabled>
            Escolha
          </option>
          {services.map((service) => (
            <option key={service.id} value={service.id}>
              {service.name}
            </option>
          ))}
        </select>
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor="cycle-employee">Profissional</Label>
        <select
          id="cycle-employee"
          name="employee"
          defaultValue=""
          disabled={!serviceId}
          className="h-10 rounded-md border border-input bg-background px-3 text-sm disabled:opacity-50"
        >
          <option value="" disabled>
            {serviceId ? (available.length === 0 ? "Ninguém atende este serviço" : "Escolha") : "Escolha o serviço primeiro"}
          </option>
          {available.map((employee) => (
            <option key={employee.id} value={employee.id}>
              {employee.display_name}
            </option>
          ))}
        </select>
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor="cycle-interval">Frequência</Label>
        <select id="cycle-interval" name="interval" defaultValue="7" className="h-10 rounded-md border border-input bg-background px-3 text-sm">
          {[7, 14, 28].map((days) => (
            <option key={days} value={days}>
              {intervalLabel(days)}
            </option>
          ))}
        </select>
      </div>

      <div className="flex flex-col gap-2">
        <Label htmlFor="cycle-date">Primeira vez</Label>
        <Input id="cycle-date" name="date" type="date" />
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor="cycle-time">Horário</Label>
        <Input id="cycle-time" name="time" type="time" defaultValue="09:00" />
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor="cycle-occurrences">Quantas datas</Label>
        <Input id="cycle-occurrences" name="occurrences" type="number" min={2} max={52} step={1} defaultValue={4} />
      </div>

      <div className="md:col-span-3">
        <Button type="submit" disabled={pending} className="h-10 rounded-full bg-accent px-5 text-accent-foreground hover:bg-accent/90">
          {pending ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <CalendarClock className="h-4 w-4" aria-hidden />}
          Agendar ciclo
        </Button>
      </div>

      {error && <p role="alert" className="text-sm text-destructive md:col-span-3">{error}</p>}
      {summary && (
        <div role="status" className="flex flex-col gap-2 rounded-xl border border-border p-4 text-sm md:col-span-3">
          <p className="font-medium">{summary.headline}</p>
          {summary.skipped.length > 0 && (
            <>
              <p className="text-muted-foreground">
                {summary.skipped.length === 1 ? "1 data foi pulada:" : `${summary.skipped.length} datas foram puladas:`}
              </p>
              <ul className="list-disc pl-5 text-muted-foreground">
                {summary.skipped.map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
            </>
          )}
        </div>
      )}
    </form>
  );
}
