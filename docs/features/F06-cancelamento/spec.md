# Spec F06 · Cancelamento

Critérios no PRD: F06-C1 a F06-C5, XF-09, XF-10, XW-02 e XW-03. Consome o evento de F02 e os ingressos de F03.

## Decisões

| Tema | Decisão | Alternativa descartada |
|---|---|---|
| Momento | Evento e ingressos mudam na mesma transação. Os 10 segundos de R11 viram zero. | Tarefa em segundo plano: abre uma janela em que o painel e a API contradizem o evento. |
| Ingressos | Um único `UPDATE` com `CASE`: `confirmed` vira `refunded` e `pending` vira `cancelled`, com `WHERE status IN ('pending','confirmed')`. | Dois `UPDATE`: um pagamento aprovado entre os dois escaparia. |
| Corrida com o gateway | O `UPDATE` do worker (F03) exige `pending`. Se ele grava antes, o `UPDATE` do cancelamento espera e reavalia a linha já confirmada; se grava depois, não encontra nada para mudar. | Travar o evento no worker: cria risco de impasse sem ganho. |
| Corrida com compra e check-in | A mesma trava do evento que F03 e F05 usam. Compra que chega depois lê `cancelled` e é recusada. | — |
| Irreversível | Não existe rota de volta. Edição e publicação já exigem estado compatível, sob a trava. | — |
| Confirmação | Bloco recolhido com aviso e botão de confirmação, sem JavaScript. | `confirm()` do navegador. |

## Rota e seção

- `POST /organizador/eventos/:id/cancelar`, com `loadOwnedEvent`. Publicado: cancela e redireciona com `setFlash`. Rascunho ou já cancelado: 409 com mensagem na gestão.
- Seção `cancelamento` em `managementSections`, só para evento publicado.
- Em evento cancelado, a gestão mostra o estado e não oferece edição, publicação nem cancelamento.
- Check-in já feito não é apagado: `checked_in_at` fica como histórico, e o status passa a `refunded`.
- Nenhuma migração: `cancelled` e `cancelled_at` já existem em `events`.
