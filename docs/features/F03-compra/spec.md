# Spec F03 · Compra e pagamento

Critérios no PRD: F03-C1 a F03-C8, XF-02, XF-03 e XF-04. Consome a sessão de F01 e o evento de F02. É a feature que sustenta F04 a F07.

## Decisões

| Tema | Decisão | Alternativa descartada |
|---|---|---|
| Lotação sob concorrência (R07) | Uma transação trava a linha do evento com `SELECT ... FOR UPDATE`, conta os ingressos `pending` e `confirmed` **num comando seguinte** e só então insere. As compras do mesmo evento entram em fila; eventos diferentes não se atrapalham. | Contador no evento: segunda fonte de verdade, que pode divergir. `SERIALIZABLE`: exige repetição. Checar e inserir sem trava: vende a mais. |
| Por que dois comandos | Em `READ COMMITTED`, cada comando enxerga o que foi confirmado antes dele. Contar no mesmo comando que esperou a trava lê a foto antiga e vende a mais. | — |
| Resposta assíncrona | A compra grava ingresso e pagamento na mesma transação e responde. Um worker no mesmo processo busca os pagamentos vencidos a cada 200 ms e aplica o resultado. | `setTimeout` em memória: perde o pagamento no reinício. Fila externa: mais um serviço. |
| Gateway simulado | `submit(cardNumber)` devolve `outcome` e `respondAt` sorteado na faixa do cartão. Quem compra não vê o resultado; ele só passa a valer em `respondAt`. | Serviço HTTP separado: não muda regra nenhuma e aumenta o que pode falhar. |
| Aplicar o resultado | `UPDATE tickets SET status = ... WHERE id = $1 AND status = 'pending'`. Se F06 já cancelou, nada muda. | Ler o status e depois gravar. |
| Faixa rápida | Sorteio de 2 a 4 s, dentro dos 2 a 5 s do brief, para o ingresso estar confirmado em até 5 s contados da compra. | Sortear até 5 s: gravação e recarga passariam do limite. |
| Preço | `price_cents` copiado do evento para o ingresso sob a mesma trava. | Buscar o preço no evento ao somar. |
| Cartão | Validado antes da transação; só os 4 últimos dígitos são gravados. | Guardar o número. |

## Banco (`migrations/030_tickets.sql`)

- `tickets`: `id text PK` (`tkt_`), `event_id FK`, `participant_id FK NULL`, `buyer_email`, `channel` (`storefront` ou `partner`), `code text UNIQUE`, `price_cents`, `status` com `CHECK` nos cinco valores, `created_at`, `checked_in_at timestamptz NULL`. Índices em `(event_id, status)` e `participant_id`.
- `payments`: `ticket_id PK FK`, `card_last4`, `outcome` (`approved` ou `declined`), `respond_at`, `processed_at NULL`. Índice parcial em `respond_at WHERE processed_at IS NULL`.

A coluna `checked_in_at` nasce aqui, mas só F05 escreve nela.

## Rotas

| Rota | Comportamento |
|---|---|
| `GET /eventos/:id` | Passa a mostrar vagas disponíveis e a compra: visitante vê link para entrar; participante vê o formulário com `cardNumber`; organizador vê que não compra. Sem vaga, todos veem `Ingressos esgotados` no lugar da compra. A vitrine também mostra vagas ou `Ingressos esgotados`. |
| `POST /eventos/:id/comprar` | `requireParticipant`. Sucesso vai para `/meus-ingressos`. Cartão inválido: 422. Sem vaga: 409 com `Ingressos esgotados`. Evento fora de venda: 404. |
| `GET /meus-ingressos` | Do mais novo para o mais antigo: evento, início, status pelo rótulo do brief e código. |

O número do cartão aceita espaços nas pontas; de resto, exatamente 16 dígitos.

## Regra que F03 acrescenta em F02 (XF-04)

Em `updateEvent`, depois de travar o evento, lotação menor que as ocupadas é recusada com 422 e mensagem que diz quantas vagas estão ocupadas. É a mesma trava da compra, então edição e compra não se cruzam.

## O que as outras features usam

```ts
// src/features/purchases/purchases.ts (as contagens ficam em seats.ts, para evitar import circular)
purchaseTicket(pool, gateway, { eventId, buyerEmail, participantId: string | null, channel, cardNumber }):
  Promise<{ ok: true; ticket: TicketRow } | { ok: false; error: 'invalid_card' | 'event_not_available' | 'sold_out' }>
countOccupiedSeats(db, eventId): Promise<number>
availableSeats(event, occupied): number              // 0 em evento cancelado, nunca negativo
listEventsWithSeats(db): Promise<(EventRow & { availableSeats: number })[]>
findTicket(db, ticketId): Promise<TicketRow | null>
type TicketRow = { id; eventId; participantId; buyerEmail; channel; code; priceCents; status; checkedInAt: Date | null; createdAt };
TICKET_STATUS_LABELS                                  // pending -> 'pendente' etc.
```

- Código: 8 caracteres de `ABCDEFGHJKLMNPQRSTUVWXY23456789`, sem os que se confundem. Colisão gera outro código, sem falhar a compra.
- O worker inicia e para junto com a aplicação (`onReady` e `onClose`), aplica um pagamento por transação, com `FOR UPDATE SKIP LOCKED`, até esvaziar os vencidos, e registra erro sem morrer. Um lote numa transação só seguraria vários ingressos e poderia formar impasse com F06.
- Ordem das travas no worker: ele não trava o evento. O `UPDATE` condicional do ingresso basta, e isso evita impasse com F06.
