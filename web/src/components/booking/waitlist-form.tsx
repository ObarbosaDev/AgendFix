// Formulário da fila de espera na página pública: aparece quando o dia escolhido não tem horário livre.
// O cliente deixa nome e telefone e a empresa o avisa se um horário vagar. Não exige login.
// Roda no navegador porque tem campos, envio e chamada ao banco.
"use client";

import { useState, useTransition } from "react"; // estado e transição de envio
import { BellRing, Check, Loader2 } from "lucide-react"; // ícones
import { Button } from "@/components/ui/button"; // botão padrão
import { Input } from "@/components/ui/input"; // campo padrão
import { Label } from "@/components/ui/label"; // rótulo padrão
import { createClient } from "@/lib/supabase/client"; // cliente do navegador
import { formatWantedDate, waitlistErrorMessage } from "@/mappers/fila.mapper"; // texto do dia e erros em português
import { joinWaitlist } from "@/services/fila.service"; // chamada à função pública do banco

// Entrada: endereço da empresa, serviço, profissional (null = qualquer) e dia escolhido (AAAA-MM-DD).
// Saída: formulário para entrar na fila; depois de entrar, a confirmação com a opção de sair.
export function WaitlistForm({
  slug,
  serviceId,
  employeeId,
  date,
}: {
  slug: string;
  serviceId: string;
  employeeId: string | null;
  date: string;
}) {
  const [pending, startTransition] = useTransition(); // true enquanto envia
  const [error, setError] = useState<string | null>(null);
  const [token, setToken] = useState<string | null>(null); // preenchido depois de entrar na fila
  const [left, setLeft] = useState(false); // true depois de sair da fila

  // Valida os campos no navegador e envia. O banco repete todas as regras.
  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const name = String(data.get("name") ?? "").trim();
    const phone = String(data.get("phone") ?? "").trim();
    const email = String(data.get("email") ?? "").trim();

    setError(null);
    if (name.length < 2) return setError("Informe seu nome.");
    if (phone.replace(/\D/g, "").length < 10) return setError("Informe o telefone com DDD.");
    if (data.get("consent") !== "on") return setError("Aceite o uso dos seus dados para entrar na fila.");

    startTransition(async () => {
      const { data: result, error: rpcError } = await joinWaitlist(createClient(), {
        slug,
        serviceId,
        employeeId,
        date,
        name,
        phone,
        email: email || null,
      });
      if (rpcError || !result) return setError(waitlistErrorMessage(rpcError?.message));
      setToken(result.token);
    });
  }

  // Sai da fila usando o token recebido ao entrar.
  function leave() {
    if (!token) return;
    startTransition(async () => {
      const { error: rpcError } = await createClient().rpc("public_leave_waitlist", { p_token: token });
      if (rpcError) return setError("Não foi possível sair da fila. Tente novamente.");
      setLeft(true);
    });
  }

  if (left) {
    return <p className="text-sm text-muted-foreground">Pronto, você saiu da fila deste dia.</p>;
  }

  // Depois de entrar: confirmação e a opção de sair.
  if (token) {
    return (
      <div role="status" className="flex flex-col gap-2 rounded-2xl border border-accent/40 bg-accent/10 p-4 text-sm">
        <p className="flex items-center gap-2 font-medium">
          <Check className="h-4 w-4" aria-hidden />
          Você está na fila para {formatWantedDate(date)}.
        </p>
        <p className="text-muted-foreground">Se um horário vagar, a empresa entra em contato com você.</p>
        <button type="button" onClick={leave} disabled={pending} className="w-fit text-xs underline underline-offset-2 disabled:opacity-50">
          Sair da fila
        </button>
        {error && <p className="text-destructive">{error}</p>}
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-4 rounded-2xl border border-dashed border-border p-5">
      <div>
        <p className="flex items-center gap-2 text-sm font-medium">
          <BellRing className="h-4 w-4" aria-hidden />
          Sem horário livre em {formatWantedDate(date)}
        </p>
        <p className="mt-1 text-sm text-muted-foreground">Entre na fila e a empresa avisa você se um horário vagar.</p>
      </div>

      <div className="grid gap-4 md:grid-cols-3">
        <div className="flex flex-col gap-2">
          <Label htmlFor="waitlist-name">Nome</Label>
          <Input id="waitlist-name" name="name" autoComplete="name" />
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor="waitlist-phone">Telefone com DDD</Label>
          <Input id="waitlist-phone" name="phone" type="tel" autoComplete="tel" placeholder="(11) 91234-5678" />
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor="waitlist-email">E-mail (opcional)</Label>
          <Input id="waitlist-email" name="email" type="email" autoComplete="email" />
        </div>
      </div>

      <label className="flex items-start gap-2 text-xs text-muted-foreground">
        <input type="checkbox" name="consent" className="mt-0.5 h-4 w-4 accent-[var(--accent)]" />
        Concordo em compartilhar meu nome e contato com a empresa apenas para este aviso.
      </label>

      <div>
        <Button type="submit" disabled={pending} className="h-10 rounded-full bg-accent px-5 text-accent-foreground hover:bg-accent/90">
          {pending && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
          Entrar na fila
        </Button>
      </div>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    </form>
  );
}
