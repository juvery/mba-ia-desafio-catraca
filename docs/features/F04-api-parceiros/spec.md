# Spec F04 · API de parceiros

Critérios no PRD: F04-C1 a F04-C6, XF-05 e XF-06. Consome o evento de F02 e a compra de F03.

## Decisões

| Tema | Decisão | Alternativa descartada |
|---|---|---|
| Autenticação | Chave única em `PARTNER_API_KEY`, conferida em `onRequest`, antes de ler o corpo. Comparação em tempo constante sobre o hash. | Conferir na rota: o corpo inválido responderia 422 antes do 401. |
| Regra de compra | Chama `purchaseTicket` de F03 com `channel: 'partner'` e `participantId: null`. Nenhuma regra de vaga é reescrita aqui. | Compra própria da API: foi assim que a primeira versão vendeu a mais. |
| Isolamento | Plugin próprio em `/api/partner`, sem sessão, sem cookie e sem a checagem de origem das páginas. Erros são sempre JSON. | Reusar o plugin das páginas. |
| Corpo ilegível | JSON quebrado, corpo ausente, tipo de conteúdo errado e corpo grande demais respondem 422 `invalid_request`. | Deixar o 400 ou 415 do framework: foge do contrato fixo. |

## Contrato HTTP

| Rota | Sucesso | Erros, nesta ordem |
|---|---|---|
| `GET /api/partner/events` | 200, lista de `{ id, name, startsAt, priceCents, availableSeats }` | 401 |
| `POST /api/partner/events/:eventId/purchases` | 202 `{ ticketId, code, status }` | 401, 422 `invalid_request`, 404 `event_not_available`, 409 `sold_out` |
| `GET /api/partner/tickets/:ticketId` | 200 `{ ticketId, code, eventId, status, checkedIn }` | 401, 404 `ticket_not_found` |

- Todo erro é `{ "error": "<código>" }`, sem outros campos. Rota desconhecida sob o prefixo exige a chave e responde 404 `{ "error": "not_found" }`.
- `startsAt` no formato `2026-12-05T21:00:00-03:00`.
- `buyerEmail` e `cardNumber` precisam ser texto. Número JSON em `cardNumber` é 422. Aqui não há tolerância a espaços no cartão.
- Compra validada antes de consultar o evento: corpo inválido em evento inexistente é 422.
- Evento esgotado continua na listagem, com `availableSeats` 0.
- Falha inesperada: 500 `{ "error": "internal_error" }`, com o detalhe só no log.
