# Contrato F05 · Check-in

## Pré-requisitos

- Produto no ar por `./scripts/up.sh`, no modo padrão, com a API de parceiros (F04) já na branch.
- Organizadores A e B e participante da seed. Chave de parceiro no `README.md`.
- `curl` com arquivo de cookies, seguindo redirecionamento (`-L`), ou navegador. Banco por `./scripts/sql.sh`.
- Se o cancelamento (F06) ainda não estiver na branch, o estado cancelado é preparado com `./scripts/sql.sh "UPDATE events SET status = 'cancelled', cancelled_at = now() WHERE id = '...'"`.
- Gates: `./scripts/gates.sh` passa no commit avaliado.

## Mapeamento

| Critério | Itens |
|---|---|
| F05-C1 | F05-I01, F05-I02 |
| F05-C2 | F05-I03, F05-I04 |
| F05-C3 | F05-I05 |
| F05-C4 | F05-I06, F05-I07 |
| F05-C5 | F05-I08 |
| F05-C6 | F05-I09 |
| F05-C7 | F05-I13 |
| XF-07 | F05-I02, F05-I10 |
| XF-08 | F05-I11 |
| XW-01 | F05-I12 |

## Itens

### F05-I01 · Código inexistente
- Quando: A informa `ZZZZZZZZ` e, depois, um código vazio.
- Então: a página de gestão exibe `Ingresso inválido para este evento` nos dois.

### F05-I02 · Código de outro evento
- Quando: o código confirmado do evento E2, do mesmo organizador, é informado em E1.
- Então: `Ingresso inválido para este evento`, e o ingresso de E2 continua sem check-in.

### F05-I03 · Evento cancelado vence as situações seguintes
- Dado: evento cancelado com três ingressos: um que estava confirmado, um que já tinha entrado e um recusado.
- Quando: o `POST` de check-in recebe cada código.
- Então: os três resultam em `Evento cancelado`, e `checked_in_at` não muda.

### F05-I04 · Código inválido vence evento cancelado
- Quando: `ZZZZZZZZ` é enviado ao `POST` do evento cancelado.
- Então: `Ingresso inválido para este evento`. A página de gestão, aberta por `GET`, mostra `Evento cancelado` na seção de check-in.

### F05-I05 · Ingresso não confirmado
- Quando: códigos de um ingresso pendente e de um recusado são informados.
- Então: `Ingresso não confirmado` nos dois, sem check-in gravado.

### F05-I06 · Entrada liberada uma vez
- Quando: o código confirmado é informado duas vezes.
- Então: `Entrada liberada` e depois `Ingresso já utilizado`. O horário gravado não muda na segunda.

### F05-I07 · Código digitado de outro jeito
- Quando: o código confirmado é informado em minúsculas e com espaços nas pontas.
- Então: `Entrada liberada`. Recarregar a página em seguida não repete a mensagem nem refaz o check-in.

### F05-I08 · Check-in simultâneo
- Dado: 5 ingressos confirmados.
- Quando: para cada um, 10 `POST` simultâneos do mesmo código, cada um com a própria sessão de A.
- Então: em cada ingresso, exatamente uma resposta `Entrada liberada`; as demais trazem `Ingresso já utilizado`.

### F05-I09 · Só o dono faz check-in
- Quando: B, o participante e um visitante enviam o `POST` no evento de A com código confirmado.
- Então: 404, 403 e redirecionamento para o login. O ingresso continua sem check-in.

### F05-I10 · Check-in na página de gestão
- Dado: dois eventos publicados de A.
- Então: o endereço de gestão de cada um tem o campo de check-in, e a mensagem aparece nesse mesmo endereço. Em evento cancelado, vale F05-I04: a mensagem entra no lugar do campo.

### F05-I11 · Do pendente à entrada
- Quando: compra na vitrine com final `0003`; check-in antes e depois da aprovação; e o mesmo com final `0004`.
- Então: `Ingresso não confirmado` e depois `Entrada liberada` para `0003`; `Ingresso não confirmado` nas duas vezes para `0004`.

### F05-I12 · Ingresso vendido pela API
- Quando: o código devolvido pela compra na API, já confirmado, é informado no check-in.
- Então: `Entrada liberada`, e `GET /api/partner/tickets/<id>` passa de `"checkedIn":false` para `"checkedIn":true`, com `status` ainda `confirmed`.

### F05-I13 · Cada envio mostra o próprio resultado
- Dado: **uma única sessão** de A, com um ingresso recusado (Y) e vários confirmados (X) do mesmo evento. "Página do envio" é o endereço do `Location` daquele `POST`, aberto com os cookies da mesma sessão.
- Quando e então:
  - Dois `POST` sem seguir o redirecionamento, primeiro Y e depois X, e as páginas abertas nas duas ordens possíveis: a de Y traz `Ingresso não confirmado`, e a de X, `Entrada liberada`. Cada uma mostra só o próprio código.
  - 100 pares de `POST` simultâneos, um com Y e outro com `ZZZZZZZZ`: toda página do envio traz a mensagem do próprio código, sem nenhuma trocada nem vazia.
  - Um `POST` com X e, antes de abrir a página do envio, a edição de outro evento salva na mesma sessão: o resultado do check-in continua lá.
  - A página do envio aberta em outra sessão de A, por B e com o id de outro evento de A: nenhuma mostra o resultado, B recebe 404, e a sessão que enviou ainda o vê depois disso.
  - Página do envio recarregada: a mensagem e o código não aparecem de novo, e o ingresso não muda.
  - Código `<b>oi</b>`: aparece escapado.
- O endereço não contém a mensagem nem o código, e o elemento `<p class="aviso" role="status">` traz só o texto literal do brief.
