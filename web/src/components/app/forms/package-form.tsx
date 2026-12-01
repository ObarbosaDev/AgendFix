// Formulário para cadastrar um pacote de sessões para um cliente: serviço, número de sessões, preço e validade.
// Valida pelo mapper, chama a função do banco e atualiza a página do cliente.
"use client";

import { useRouter } from "next/navigation"; // atualiza a página depois de gravar
import { useState, useTransition } from "react"; // estado e transição de envio
import { Loader2, PackagePlus } from "lucide-react"; // ícones
import { Button } from "@/components/ui/button"; // botão padrão
import { Input } from "@/components/ui/input"; // campo padrão
import { Label } from "@/components/ui/label"; // rótulo padrão
import { useToast } from "@/components/ui/toast"; // aviso de sucesso ou erro
import { createClient } from "@/lib/supabase/client"; // cliente do navegador
import { packageErrorMessage, validatePackageForm } from "@/mappers/pacotes.mapper"; // regras puras do formulário
import { createPackage } from "@/services/pacotes.service"; // chamada à função do banco

// Entrada: id do cliente e os serviços ativos da empresa.
// Saída: formulário de pacote. Limpa os campos e atualiza a página depois de salvar.
export function PackageForm({ customerId, services }: { customerId: string; services: { id: string; name: string }[] }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition(); // true enquanto grava
  const [error, setError] = useState<string | null>(null);
  const { notify } = useToast();

  // Valida os campos e cadastra o pacote. O banco repete todas as regras.
  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget; // guarda o formulário para limpar depois
    const data = new FormData(form);
    const today = new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" }); // AAAA-MM-DD de hoje

    setError(null);
    const checked = validatePackageForm(
      {
        serviceId: String(data.get("service") ?? ""),
        sessions: String(data.get("sessions") ?? ""),
        price: String(data.get("price") ?? ""),
        expiresAt: String(data.get("expiresAt") ?? ""),
      },
      today,
    );
    if (!checked.ok) return setError(checked.error);

    startTransition(async () => {
      const { error: rpcError } = await createPackage(createClient(), { customerId, ...checked.value });
      if (rpcError) {
        setError(packageErrorMessage(rpcError.message));
        notify("Não foi possível cadastrar o pacote.", "error");
        return;
      }
      notify("Pacote cadastrado");
      form.reset(); // limpa os campos
      router.refresh(); // mostra o pacote novo na lista
    });
  }

  if (services.length === 0) {
    return <p className="text-sm text-muted-foreground">Cadastre um serviço antes de criar pacotes.</p>;
  }

  return (
    <form onSubmit={handleSubmit} className="grid gap-4 rounded-2xl border border-border bg-background p-6 md:grid-cols-[2fr_1fr_1fr_1fr_auto] md:items-end">
      <div className="flex flex-col gap-2">
        <Label htmlFor="package-service">Serviço</Label>
        <select id="package-service" name="service" defaultValue="" className="h-10 rounded-md border border-input bg-background px-3 text-sm">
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
        <Label htmlFor="package-sessions">Sessões</Label>
        <Input id="package-sessions" name="sessions" type="number" min={1} max={200} step={1} defaultValue={8} />
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor="package-price">Preço (opcional)</Label>
        <Input id="package-price" name="price" inputMode="decimal" placeholder="640,00" />
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor="package-expires">Validade (opcional)</Label>
        <Input id="package-expires" name="expiresAt" type="date" />
      </div>
      <Button type="submit" disabled={pending} className="h-10 rounded-full bg-accent px-5 text-accent-foreground hover:bg-accent/90">
        {pending ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <PackagePlus className="h-4 w-4" aria-hidden />}
        Cadastrar
      </Button>
      {error && <p role="alert" className="text-sm text-destructive md:col-span-5">{error}</p>}
    </form>
  );
}
