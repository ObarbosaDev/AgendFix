// Botão de apagar um pacote cadastrado por engano, com confirmação em duas etapas.
// O banco só permite apagar pacote que ainda não teve nenhuma sessão usada, para não perder o histórico.
// Roda no navegador porque tem clique, estado e chamada ao banco.
"use client";

import { useRouter } from "next/navigation"; // para atualizar a tela depois de apagar
import { useState, useTransition } from "react"; // estado e transição de carregamento
import { Loader2, Trash2 } from "lucide-react"; // ícones de carregamento e de apagar
import { useToast } from "@/components/ui/toast"; // aviso de sucesso ou erro
import { createClient } from "@/lib/supabase/client"; // cliente do navegador
import { deleteUnusedPackage } from "@/services/pacotes.service"; // remoção no banco

// Entrada: id do pacote.
// Saída: botão "Apagar". O primeiro clique pede confirmação; só o segundo apaga de fato.
export function DeletePackage({ packageId }: { packageId: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition(); // true enquanto apaga
  const [confirming, setConfirming] = useState(false); // true depois do primeiro clique
  const { notify } = useToast();

  // Apaga o pacote. Se o banco não apagar nenhuma linha, o pacote já foi usado ou o usuário não pode.
  function remove() {
    startTransition(async () => {
      const { data, error } = await deleteUnusedPackage(createClient(), packageId);
      if (error || !data || data.length === 0) {
        setConfirming(false);
        notify("Só o dono ou administrador apaga, e apenas pacote sem sessões usadas.", "error");
        return;
      }
      setConfirming(false);
      notify("Pacote apagado");
      router.refresh(); // o pacote sai da lista
    });
  }

  // Primeira etapa: só o botão.
  if (!confirming) {
    return (
      <button
        type="button"
        onClick={() => setConfirming(true)}
        className="flex h-9 items-center gap-1.5 rounded-full border border-border px-3 text-xs transition-colors hover:border-destructive hover:text-destructive"
      >
        <Trash2 className="h-3.5 w-3.5" aria-hidden />
        Apagar
      </button>
    );
  }

  // Segunda etapa: confirmação explícita, com opção de voltar sem apagar.
  return (
    <div className="flex flex-col items-end gap-2 text-xs">
      <p className="text-right text-muted-foreground">Apagar este pacote? Isso não pode ser desfeito.</p>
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
          Sim, apagar
        </button>
      </div>
    </div>
  );
}
