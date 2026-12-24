# Contrato F07 · Painel

## Pré-requisitos

- Produto no ar por `./scripts/up.sh`, no modo padrão, com F01 a F06 na branch.
- Organizadores A e B e participante da seed. Chave de parceiro no `README.md`.
- `curl` com arquivo de cookies ou navegador. Banco por `./scripts/sql.sh`.
- Gates: `./scripts/gates.sh` passa no commit avaliado.

## Mapeamento

| Critério | Itens |
|---|---|
| F07-C1 | F07-I01, F07-I02 |
| F07-C2 | F07-I03 |
| F07-C3 | F07-I04 |
| F07-C4 | F07-I05, F07-I06 |
| XF-11 | F07-I07 |
| XF-12 | F07-I08 |
| XF-13 | F07-I09 |
| XF-14 | F07-I10 |
| XF-15 | F07-I11 |

## Itens

### F07-I01 · Painel de evento sem vendas
- Então: a gestão de um evento novo de lotação 5 mostra Confirmados 0, Pendentes 0, Check-ins 0, Vagas disponíveis 5, Receita R$ 0,00 e Estornados 0.

### F07-I02 · Números batem com o banco
- Dado: evento com ingressos confirmados, pendentes e recusados, dos dois canais.
- Então: cada número da página é igual ao calculado por SQL direto em `tickets`.

### F07-I03 · Receita com preço da compra
- Dado: duas vendas confirmadas a `100,00`.
- Quando: o preço muda para `150,00` e há mais uma venda confirmada.
- Então: a Receita é `R$ 200,00` antes da terceira venda e `R$ 350,00` depois dela.

### F07-I04 · Recusado não conta
- Quando: uma compra com final `0002` é recusada.
- Então: nenhum dos seis números difere do que era antes da compra.

### F07-I05 · Painel só do dono
- Quando: B, o participante e um visitante abrem a gestão do evento de A.
- Então: 404, 403 e login, sem nenhum número do painel.

### F07-I06 · Um evento não soma no outro
- Dado: dois eventos de A, com vendas só no primeiro.
- Então: o painel do segundo continua zerado.

### F07-I07 · Mudança de lotação
- Dado: evento de lotação 5 com 2 ocupadas.
- Quando: A muda a lotação para 8 e depois para 2.
- Então: Vagas disponíveis passa de 3 para 6 e depois para 0.

### F07-I08 · Venda na vitrine
- Quando: o participante compra com final `0001`.
- Então: logo após a compra, Pendentes soma 1, Vagas disponíveis cai 1 e a Receita não muda. Depois da aprovação, Confirmados soma 1, Pendentes volta e a Receita soma o preço.

### F07-I09 · Venda na API
- Quando: uma compra pela API com final `0001` é confirmada.
- Então: o painel muda como em F07-I08.

### F07-I10 · Entrada
- Quando: um dos confirmados passa pelo check-in e o mesmo código é informado de novo.
- Então: Check-ins soma 1, uma vez só. Confirmados e Receita não mudam.

### F07-I11 · Cancelamento
- Dado: evento com 2 confirmados, sendo 1 com check-in, e 1 pendente com final `0003`.
- Quando: o evento é cancelado.
- Então: Confirmados 0, Pendentes 0, Check-ins 0, Vagas disponíveis 0, Receita R$ 0,00 e Estornados 2. Continua assim 45 s depois da compra pendente.
