// Botão de cancelar o ciclo inteiro de um cliente fixo, com confirmação em duas etapas.
// Cancela só os atendimentos futuros e ainda abertos; o que já foi concluído fica como está.
// Roda no navegador porque tem clique, estado e chamada ao banco.
"use client";

import { useRouter } from "next/navigation"; // para atualizar a tela depois de cancelar
import { useState, useTransition } from "react"; // estado e transição de carregamento
import { Loader2, X } from "lucide-react"; // ícones de carregamento e de cancelar
import { useToast } from "@/components/ui/toast"; // aviso de sucesso ou erro
import { createClient } from "@/lib/supabase/client"; // cliente do navegador
import { cancelCycle } from "@/services/ciclos.service"; // cancelamento no banco

// Entrada: id do ciclo e quantos atendimentos futuros abertos ele tem.
// Saída: botão "Cancelar ciclo". O primeiro clique pede confirmação; só o segundo cancela de fato.
export function CancelCycle({ seriesId, upcoming }: { seriesId: string; upcoming: number }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition(); // true enquanto cancela
  const [confirming, setConfirming] = useState(false); // true depois do primeiro clique
  const { notify } = useToast();

  // Chama a função do banco que cancela os atendimentos futuros do ciclo.
  function cancel() {
    startTransition(async () => {
      const { data, error } = await cancelCycle(createClient(), seriesId);
      if (error || !data) {
        notify("Não foi possível cancelar o ciclo.", "error");
        return;
      }
      setConfirming(false);
      notify(data.cancelled === 1 ? "1 atendimento cancelado" : `${data.cancelled} atendimentos cancelados`);
      router.refresh(); // os atendimentos cancelados saem da contagem
    });
  }

  // Sem nada pela frente, não há o que cancelar.
  if (upcoming === 0) return null;

  // Primeira etapa: só o botão.
  if (!confirming) {
    return (
      <button
        type="button"
        onClick={() => setConfirming(true)}
        className="flex h-9 items-center gap-1.5 rounded-full border border-border px-3 text-xs transition-colors hover:border-destructive hover:text-destructive"
      >
        <X className="h-3.5 w-3.5" aria-hidden />
        Cancelar ciclo
      </button>
    );
  }

  // Segunda etapa: confirmação explícita, com opção de voltar sem cancelar.
  return (
    <div className="flex flex-col items-end gap-2 text-xs">
      <p className="text-right text-muted-foreground">
        Cancelar {upcoming === 1 ? "o 1 atendimento futuro" : `os ${upcoming} atendimentos futuros`} deste ciclo? Os horários ficam livres.
      </p>
      <div className="flex gap-2">
        <button type="button" onClick={() => setConfirming(false)} className="h-8 rounded-full px-3 text-muted-foreground hover:text-foreground">
          Voltar
        </button>
        <button
          type="button"
          onClick={cancel}
          disabled={pending}
          className="flex h-8 items-center gap-1.5 rounded-full bg-destructive px-3 font-medium text-white disabled:opacity-50"
        >
          {pending && <Loader2 className="h-3 w-3 animate-spin" aria-hidden />}
          Sim, cancelar
        </button>
      </div>
    </div>
  );
}
