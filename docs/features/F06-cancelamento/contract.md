# Contrato F06 · Cancelamento

## Pré-requisitos

- Produto no ar por `./scripts/up.sh`, no modo padrão, com F04 e F05 já na branch.
- Organizadores A e B e participante da seed. Chave de parceiro no `README.md`.
- `curl` com arquivo de cookies ou navegador. Banco por `./scripts/sql.sh`.
- Gates: `./scripts/gates.sh` passa no commit avaliado.

## Mapeamento

| Critério | Itens |
|---|---|
| F06-C1 | F06-I01, F06-I02 |
| F06-C2 | F06-I03, F06-I04 |
| F06-C3 | F06-I05 |
| F06-C4 | F06-I06 |
| F06-C5 | F06-I07 |
| XF-09 | F06-I08 |
| XF-10 | F06-I09, F06-I10 |
| XW-02 | F06-I11 |
| XW-03 | F06-I12 |

## Itens

### F06-I01 · Cancelar pela página de gestão
- Quando: A cancela um evento publicado pelo formulário da gestão.
- Então: a página passa a mostrar o evento como cancelado, e o banco tem `status = 'cancelled'` e `cancelled_at` preenchido.

### F06-I02 · Rascunho não é cancelado
- Quando: `POST` de cancelar num rascunho.
- Então: 409 com mensagem, o evento continua `draft`, e a gestão de rascunho não oferece cancelar.

### F06-I03 · Gestão de evento cancelado
- Então: a página não tem formulário de edição, nem botão de publicar, nem de cancelar.

### F06-I04 · Requisição direta em evento cancelado
- Quando: `POST` em editar com dados válidos, em publicar e em cancelar.
- Então: os três respondem 409, e a linha do evento não muda.

### F06-I05 · Destino dos ingressos
- Dado: evento com ingressos confirmado, confirmado com check-in, pendente (final `0003`) e recusado.
- Quando: o evento é cancelado.
- Então: em até 10 s, ficam `refunded`, `refunded`, `cancelled` e `declined`. "Meus ingressos" mostra `estornado`, `cancelado` e `recusado`.

### F06-I06 · Resposta tardia do gateway
- Dado: compras pendentes com finais `0003` e `0004` no momento do cancelamento.
- Então: 45 s depois das compras, as duas continuam `cancelled`.

### F06-I07 · Só o dono cancela
- Quando: B, o participante e um visitante enviam o `POST` de cancelar no evento de A.
- Então: 404, 403 e redirecionamento para o login. O evento continua publicado.

### F06-I08 · Fora da vitrine
- Então: depois de cancelado, o evento não aparece em `/`, e `/eventos/<id>` responde 404.

### F06-I09 · Compra na vitrine depois do cancelamento
- Quando: `POST` de compra na vitrine com o evento já cancelado.
- Então: 404, e nenhum ingresso é criado.

### F06-I10 · Corrida entre compra e cancelamento
- Dado: 5 eventos de lotação 50.
- Quando: em cada um, 30 compras simultâneas e, no meio delas, o cancelamento.
- Então: depois de 10 s, nenhum dos eventos tem ingresso `pending` nem `confirmed`, e toda compra respondida com sucesso corresponde a um ingresso `cancelled`, `refunded` ou `declined`.

### F06-I11 · Efeito na API de parceiros
- Dado: evento com um ingresso confirmado e um pendente, vendidos pela API.
- Quando: o evento é cancelado.
- Então: sai da listagem, compra responde 404 `{"error":"event_not_available"}`, e as consultas trazem `refunded` e `cancelled`.

### F06-I12 · Efeito no check-in
- Quando: depois do cancelamento, o código que estava confirmado é enviado ao check-in.
- Então: `Evento cancelado`, e o ingresso continua `refunded`, sem novo check-in. A gestão mostra `Evento cancelado` na seção de check-in.
