# Contrato F04 · API de parceiros

## Pré-requisitos

- Produto no ar por `./scripts/up.sh`, no modo padrão. Chave de parceiro no `README.md`.
- `$API` é o endereço do produto e `$KEY` é a chave. Organizador A e participante da seed.
- Gates: `./scripts/gates.sh` passa no commit avaliado.

## Mapeamento

| Critério | Itens |
|---|---|
| F04-C1 | F04-I01, F04-I02 |
| F04-C2 | F04-I03 |
| F04-C3 | F04-I04 |
| F04-C4 | F04-I05, F04-I06, F04-I07 |
| F04-C5 | F04-I08, F04-I09 |
| F04-C6 | F04-I10 |
| XF-05 | F04-I11 |
| XF-06 | F04-I12, F04-I13 |

## Itens

### F04-I01 · Sem chave ou com chave errada
- Quando: as três rotas são chamadas sem `X-Api-Key`, com chave errada e com chave vazia.
- Então: as nove respondem 401 com corpo exatamente `{"error":"unauthorized"}`.

### F04-I02 · A chave vem antes do corpo
- Quando: `POST` de compra sem chave e com JSON quebrado.
- Então: 401, não 422.

### F04-I03 · Formato da listagem
- Dado: um evento publicado e um rascunho.
- Então: 200 com uma lista. Cada item tem só `id` (texto), `name`, `startsAt` com offset `-03:00`, `priceCents` inteiro e `availableSeats` inteiro. O rascunho não aparece.

### F04-I04 · Compra aceita
- Quando: compra com cartão lento `4000000000000003`.
- Então: em menos de 2 s, 202 com só `ticketId`, `code` e `status` igual a `pending`.

### F04-I05 · Corpo inválido
- Quando: sem `buyerEmail`; sem `cardNumber`; e-mail `abc`; cartão `123`; cartão com 17 dígitos; cartão como número JSON; JSON quebrado; corpo vazio; corpo `[]`.
- Então: todos respondem 422 `{"error":"invalid_request"}`, e nenhum ingresso é criado.

### F04-I06 · Evento indisponível
- Quando: compra válida em id inexistente e em rascunho.
- Então: 404 `{"error":"event_not_available"}`.

### F04-I07 · Ordem dos erros
- Quando: corpo inválido em evento inexistente; corpo inválido em evento esgotado; corpo válido em evento esgotado.
- Então: 422, 422 e 409 `{"error":"sold_out"}`.

### F04-I08 · Consulta de ingresso
- Quando: consulta do ingresso de F04-I04 e de um aprovado.
- Então: 200 com só `ticketId`, `code`, `eventId`, `status` e `checkedIn` `false`. O status acompanha a resposta do gateway: `pending`, depois `confirmed` ou `declined`.

### F04-I09 · Ingresso inexistente
- Então: 404 `{"error":"ticket_not_found"}`.

### F04-I10 · Rajada pela API
- Dado: dois eventos novos de lotação 5.
- Quando: em cada um, 30 compras simultâneas pelo comando do Fluxo do avaliador (`seq 30 | xargs -P 30 ... curl`).
- Então: nas duas rodadas, exatamente 5 respostas 202 e 25 respostas 409.

### F04-I11 · Evento da área de organizador chega à API
- Quando: A cria um evento, publica e depois edita nome, preço e lotação.
- Então: ele só entra na listagem depois de publicado, com `priceCents` e `startsAt` iguais aos digitados, e a edição aparece na consulta seguinte.

### F04-I12 · As vagas são as mesmas nos dois canais
- Dado: evento de lotação 2.
- Quando: uma compra pela API com cartão `0004` e uma pela vitrine com `0001`.
- Então: `availableSeats` é 0, a API responde 409, a vitrine exibe `Ingressos esgotados` e, depois da recusa do cartão lento, `availableSeats` é 1.

### F04-I13 · Ingresso da vitrine consultável pela API
- Quando: o `id` do ingresso comprado na vitrine, lido do banco, é consultado na API.
- Então: 200, com o mesmo código que aparece em "Meus ingressos".
