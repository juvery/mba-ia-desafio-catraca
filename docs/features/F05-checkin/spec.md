# Spec F05 · Check-in

Critérios no PRD: F05-C1 a F05-C7, XF-07, XF-08 e XW-01. Consome a página de gestão de F02 e o ingresso de F03.

## Decisões

| Tema | Decisão | Alternativa descartada |
|---|---|---|
| Decisão única | Uma função `checkIn(pool, { event, code })` devolve um de cinco resultados, avaliados na ordem de R10. A mensagem sai de um mapa único. | Mensagens espalhadas pela rota. |
| Concorrência | Transação que trava o evento, como manda o AGENTS.md, e depois o ingresso. Assim o check-in não se cruza com o cancelamento de F06 nem com outro check-in do mesmo código. | Só `UPDATE ... WHERE checked_in_at IS NULL`: resolve o duplo, mas deixa entrar durante um cancelamento. |
| Mensagem | `redirectWithNotice` (F01): cada envio grava um aviso próprio, de uso único, ligado à sessão e ao endereço de gestão, e o redirecionamento leva só o identificador dele. Recarregar a página não refaz o check-in nem repete a mensagem. | `setFlash`: é um campo só por sessão, e duas abas mostravam o resultado uma da outra. Mensagem na URL: pode ser forjada na porta do evento. |
| Código conferido | Aparece ao lado da mensagem, fora do elemento do aviso, escapado e cortado em 40 caracteres. O texto do aviso continua literal. | Juntar o código à mensagem: mudaria o texto fixo do brief. |
| Evento cancelado | A seção mostra `Evento cancelado` no lugar do campo. O `POST` continua atendendo e segue a lista de R10. | Bloquear o `POST` com 409: quebraria a ordem da lista. |

## Ordem de decisão

1. Não existe ingresso com esse código neste evento: `Ingresso inválido para este evento`.
2. Evento cancelado: `Evento cancelado`.
3. Ingresso não confirmado: `Ingresso não confirmado`.
4. `checked_in_at` preenchido: `Ingresso já utilizado`.
5. Grava `checked_in_at = now()`: `Entrada liberada`.

O status usado em 2 é o lido **depois** da trava, não o da página.

## Rota e seção

- `POST /organizador/eventos/:id/check-in`, com `loadOwnedEvent` e campo `code`. O código é normalizado: sem espaços nas pontas e em maiúsculas. Vazio cai na situação 1.
- Seção `check-in` em `managementSections`, que aparece em qualquer estado do evento. Traz o formulário de código; em evento cancelado, traz `Evento cancelado` no lugar dele.
- O check-in usa `checked_in_at`, que já existe em `tickets`. A tabela dos avisos (`notices`) é da F01, em `migrations/040_notices.sql`.
