# Contrato F03 · Compra e pagamento

## Pré-requisitos

- Produto no ar por `./scripts/up.sh`, no modo padrão: cartão rápido responde em 2 a 5 s e lento em 30 a 40 s.
- Organizador A, organizador B e participante da seed, e um segundo participante criado pela interface.
- `curl` com arquivo de cookies ou navegador. Banco por `./scripts/sql.sh`.
- Gates: `./scripts/gates.sh` passa no commit avaliado.
- Os itens lentos podem ser disparados juntos, em eventos diferentes.

## Mapeamento

| Critério | Itens |
|---|---|
| F03-C1 | F03-I01, F03-I02 |
| F03-C2 | F03-I03, F03-I04 |
| F03-C3 | F03-I05, F03-I06 |
| F03-C4 | F03-I07 |
| F03-C5 | F03-I08 |
| F03-C6 | F03-I09 |
| F03-C7 | F03-I10, F03-I11 |
| F03-C8 | F03-I12 |
| XF-02 | F03-I13 |
| XF-03 | F03-I14 |
| XF-04 | F03-I15, F03-I16 |

## Itens

### F03-I01 · Compra responde sem esperar o gateway
- Quando: o participante compra com `4000000000000003`.
- Então: a resposta chega em menos de 2 s, e o ingresso aparece como `pendente` em "Meus ingressos".

### F03-I02 · Pendente ocupa vaga
- Dado: evento de lotação 2 e a compra pendente do item anterior.
- Então: a página pública mostra 1 vaga disponível.

### F03-I03 · Aprovação rápida
- Quando: compra com `4000000000000001`.
- Então: em até 5 s contados da compra, recarregando, o ingresso está `confirmado`. Repita 5 vezes.

### F03-I04 · Recusa rápida libera a vaga
- Quando: compra com `4000000000000002` e outra com `4000000000009999`.
- Então: as duas ficam `recusado` em até 6 s, e as vagas disponíveis voltam ao valor de antes.

### F03-I05 · Aprovação lenta
- Quando: compra com final `0003`.
- Então: continua `pendente` aos 28 s e está `confirmado` aos 42 s.

### F03-I06 · Recusa lenta
- Quando: compra com final `0004`.
- Então: continua `pendente` aos 28 s, está `recusado` aos 42 s e a vaga volta.

### F03-I07 · Cartão inválido não cria ingresso
- Quando: tenta comprar com `123`, com 17 dígitos, com `4000-0000-0000-0001`, com letras e vazio.
- Então: cada um responde 422 com mensagem, e a contagem de `tickets` não muda.

### F03-I08 · Esgotado na vitrine
- Dado: evento com todas as vagas ocupadas.
- Então: a página do evento exibe `Ingressos esgotados` e não oferece a compra. Um `POST` direto em `/eventos/<id>/comprar` com cartão válido responde 409 com o mesmo texto e não cria ingresso.

### F03-I09 · Rajada não passa da lotação
- Dado: 10 eventos novos de lotação 5.
- Quando: em cada um, 30 `POST` de compra simultâneos com cartão válido (`xargs -P 30`).
- Então: em todos, exatamente 5 redirecionam para "Meus ingressos" e 25 respondem 409, e o banco tem 5 ingressos.

### F03-I10 · Código único
- Então: `SELECT count(*), count(DISTINCT code) FROM tickets` traz dois números iguais, a coluna tem restrição de unicidade e o código tem 8 caracteres.

### F03-I11 · "Meus ingressos" só traz os próprios
- Dado: compras de dois participantes.
- Então: cada um vê evento, status e código só dos próprios. Visitante é levado ao login.

### F03-I12 · Pagamento sobrevive a reinício
- Quando: compra com final `0003` e, em seguida, `docker compose restart app`.
- Então: depois de até 45 s da compra, o ingresso está `confirmado`.

### F03-I13 · Quem pode comprar
- Quando: um participante recém-cadastrado compra; um visitante e o organizador A enviam o mesmo `POST`.
- Então: o ingresso do participante fica com o id dele e aparece na conta dele; o visitante vai para o login; o organizador recebe 403. Só um ingresso é criado.

### F03-I14 · Só evento publicado vende
- Quando: `POST` de compra em evento rascunho e em id inexistente.
- Então: os dois respondem 404 sem criar ingresso. Depois de publicado, a página mostra vagas iguais à lotação e a compra funciona.

### F03-I15 · Lotação respeita as vagas ocupadas
- Dado: evento de lotação 3 com 1 confirmado e 1 pendente.
- Quando: o organizador edita a lotação para 1, depois para 2, depois para 4.
- Então: 1 é rejeitado com 422 e nada muda; 2 e 4 são aceitos, e as vagas disponíveis acompanham.

### F03-I16 · Preço novo só vale depois
- Dado: um ingresso comprado a `100,00`.
- Quando: o preço muda para `150,00` e há outra compra.
- Então: `price_cents` é 10000 no primeiro e 15000 no segundo.
