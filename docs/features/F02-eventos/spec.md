# Spec F02 · Eventos

Critérios no PRD: F02-C1 a F02-C6 e XF-01. Consome a sessão de F01. Provê o evento, a vitrine e a página de gestão.

## Decisões

| Tema | Decisão | Alternativa descartada |
|---|---|---|
| Estado | Coluna `status` com `draft`, `published`, `cancelled`. O valor `cancelled` nasce aqui; quem faz a transição é F06. | Dois booleanos: permitem estado impossível. |
| Edição | Transação com `SELECT ... FOR UPDATE` no evento e só depois a validação que depende do banco. F03 encaixa a regra de lotação nesse ponto. | Validar antes de travar: corrida com compra e cancelamento. |
| Evento de outro dono | 404 idêntico ao de id inexistente. | 403: revela que o evento existe. |
| Página de gestão | Montada por seções registradas (`managementSections`). F05, F06 e F07 entram sem reescrever a página. | Um arquivo único que toda feature edita. |
| Dinheiro | `price_cents integer`. | `numeric` ou ponto flutuante. |
| Data | `timestamptz`; formulário e tela em `America/Sao_Paulo`, offset fixo `-03:00`. | Fuso do navegador. |

## Banco (`migrations/020_events.sql`)

`events`: `id text PK` (`evt_`), `organizer_id FK users`, `name`, `venue`, `starts_at timestamptz`, `capacity integer CHECK (capacity >= 1)`, `price_cents integer CHECK (price_cents > 0)`, `status text DEFAULT 'draft' CHECK (...)`, `created_at`, `cancelled_at timestamptz NULL`. Índice por `organizer_id`.

## Validação

- `name` e `venue`: obrigatórios, até 200 caracteres.
- `startsAt`: formato de `datetime-local` (`AAAA-MM-DDTHH:MM`, segundos opcionais), data que existe no calendário e no futuro.
- `capacity`: só dígitos, de 1 a 1.000.000.
- `price`: em reais. Aceita `100`, `100,00`, `100.00` e `1.234,56`. Com vírgula, ponto é milhar; sem vírgula, ponto seguido de 1 ou 2 dígitos finais é decimal, e seguido de 3 é milhar. De R$ 0,01 a R$ 1.000.000,00. Nada de ponto flutuante na conversão.
- Erro responde 422, com a lista de mensagens e os valores digitados de volta no formulário.

## Rotas

| Rota | Comportamento |
|---|---|
| `GET /` | Vitrine: publicados, por data de início. |
| `GET /eventos/:id` | Página pública. Só publicado; o resto é 404. F03 põe a compra aqui. |
| `GET /organizador` | Lista dos próprios eventos com estado e link para a gestão. |
| `GET /organizador/eventos/novo`, `POST /organizador/eventos` | Criação, com campos `name`, `startsAt`, `venue`, `capacity`, `price`. Sucesso vai para a gestão. |
| `GET /organizador/eventos/:id` | Página de gestão. |
| `POST /organizador/eventos/:id/editar` | Mesmos campos da criação. |
| `POST /organizador/eventos/:id/publicar` | Só a partir de rascunho. |

Ação recusada pelo estado (publicar de novo, editar cancelado) responde 409 com mensagem, na própria página de gestão. Sucesso usa redirecionamento e `setFlash`.

## O que as outras features usam

```ts
// src/features/events/events.ts
type EventRow = { id; organizerId; name; venue; startsAt: Date; capacity; priceCents; status; cancelledAt: Date | null };
listEventsOnSale(db): Promise<EventRow[]>
findEventOnSale(db, id): Promise<EventRow | null>
findOwnedEvent(db, id, organizerId): Promise<EventRow | null>
lockEvent(tx, id): Promise<EventRow | null>           // SELECT ... FOR UPDATE

// src/features/events/management.ts
type ManagementSection = { id: string; order: number; render(ctx: { event: EventRow; db: Db }): Promise<SafeHtml | null> };
app.managementSections: ManagementSection[]            // uma lista por aplicação; cada feature usa push
loadOwnedEvent                                         // preHandler: dono ou 404, em GET e POST; põe o evento na request
renderManagement(request, reply, event, { status?, errors?, values? })
```

- `src/shared/money.ts`: `parseReais(text): number | null` e `formatReais(cents)`, que devolve `R$ 1.234,56` com espaço comum entre `R$` e o número.
- `src/shared/dates.ts`: `parseLocalDateTime`, `formatDateTime` (tela) e `toIsoLocal` (`2026-12-05T21:00:00-03:00`, usado por F04).
