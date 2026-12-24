# Spec F07 · Painel

Critérios no PRD: F07-C1 a F07-C4 e XF-11 a XF-15. Consome a gestão de F02, os ingressos de F03 e os efeitos de F04, F05 e F06.

## Decisões

| Tema | Decisão | Alternativa descartada |
|---|---|---|
| Origem dos números | Uma única consulta a `tickets`, com `count(*) FILTER` e `sum(price_cents) FILTER`, a cada abertura da página. | Totais guardados: foi assim que o estorno virou receita na primeira versão. |
| Foto coerente | Os seis números saem do mesmo comando. | Um comando por número: podem se contradizer durante uma venda. |
| Vagas disponíveis | `availableSeats` de F03, com pendentes mais confirmados do mesmo resultado. | Refazer a conta. |
| Canal | Não filtra `channel`. Vitrine e API somam juntas. | — |

## Definições em SQL

| Número | Filtro |
|---|---|
| Confirmados | `status = 'confirmed'` |
| Pendentes | `status = 'pending'` |
| Check-ins | `status = 'confirmed' AND checked_in_at IS NOT NULL` |
| Vagas disponíveis | lotação − pendentes − confirmados; 0 se cancelado |
| Receita | soma de `price_cents` com `status = 'confirmed'` |
| Estornados | `status = 'refunded'` |

O filtro de Check-ins exige `confirmed`: depois do cancelamento, `checked_in_at` continua preenchido como histórico e não pode contar.

## Seção

- `painel` em `managementSections`, primeira da página, em qualquer estado do evento.
- Cada número numa linha de tabela com o rótulo exato: `Confirmados`, `Pendentes`, `Check-ins`, `Vagas disponíveis`, `Receita`, `Estornados`. Receita por `formatReais`, ex.: `R$ 350,00` e `R$ 0,00`.
- Sem rota nova e sem migração. A guarda de dono é a da página de gestão.
