// Botão de remover um bloqueio de agenda, com confirmação em duas etapas.
// Remove só depois que o usuário confirma e atualiza a tela. Os horários voltam a ficar livres.
// Roda no navegador porque tem clique, estado e chamada ao banco.
"use client";

import { useRouter } from "next/navigation"; // para atualizar a tela depois de remover
import { useState, useTransition } from "react"; // estado e transição de carregamento
import { Loader2, Trash2 } from "lucide-react"; // ícones de carregamento e de remover
import { useToast } from "@/components/ui/toast"; // aviso de sucesso ou erro
import { createClient } from "@/lib/supabase/client"; // cliente do navegador
import { deleteException } from "@/services/bloqueios.service"; // remoção no banco

// Entrada: id do bloqueio.
// Saída: botão "Remover". O primeiro clique pede confirmação; só o segundo remove de fato.
export function DeleteException({ exceptionId }: { exceptionId: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition(); // true enquanto remove
  const [confirming, setConfirming] = useState(false); // true depois do primeiro clique
  const { notify } = useToast();

  // Remove o bloqueio e libera os horários.
  function remove() {
    startTransition(async () => {
      const supabase = createClient();
      const { error } = await deleteException(supabase, exceptionId);
      if (error) {
        notify("Não foi possível remover o bloqueio.", "error");
        return;
      }
      setConfirming(false);
      notify("Bloqueio removido");
      router.refresh(); // o bloqueio sai da lista
    });
  }

  // Primeira etapa: só o botão de remover.
  if (!confirming) {
    return (
      <button
        type="button"
        onClick={() => setConfirming(true)}
        className="flex h-9 items-center gap-1.5 rounded-full border border-border px-3 text-xs transition-colors hover:border-destructive hover:text-destructive"
      >
        <Trash2 className="h-3.5 w-3.5" aria-hidden />
        Remover
      </button>
    );
  }

  // Segunda etapa: confirmação explícita, com opção de voltar sem remover.
  return (
    <div className="flex flex-col items-end gap-2 text-xs">
      <p className="text-right text-muted-foreground">Remover este bloqueio? Os horários voltam a ficar livres para agendar.</p>
      <div className="flex gap-2">
        <button type="button" onClick={() => setConfirming(false)} className="h-8 rounded-full px-3 text-muted-foreground hover:text-foreground">
          Voltar
        </button>
        <button
          type="button"
          onClick={remove}
          disabled={pending}
          className="flex h-8 items-center gap-1.5 rounded-full bg-destructive px-3 font-medium text-white disabled:opacity-50"
        >
          {pending && <Loader2 className="h-3 w-3 animate-spin" aria-hidden />}
          Sim, remover
        </button>
      </div>
    </div>
  );
}
