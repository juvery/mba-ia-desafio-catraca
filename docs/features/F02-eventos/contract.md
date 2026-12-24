# Contrato F02 · Eventos

## Pré-requisitos

- Produto no ar por `./scripts/up.sh`. Organizadores A e B e participante da seed.
- `curl` com arquivo de cookies ou navegador. Banco por `./scripts/sql.sh`.
- Gates: `./scripts/gates.sh` passa no commit avaliado.
- "Dados válidos": nome e local preenchidos, início no mês seguinte, lotação 2, preço `100,00`.

## Mapeamento

| Critério | Itens |
|---|---|
| F02-C1 | F02-I01, F02-I02, F02-I03 |
| F02-C2 | F02-I04 |
| F02-C3 | F02-I05 |
| F02-C4 | F02-I06, F02-I07 |
| F02-C5 | F02-I08 |
| F02-C6 | F02-I09, F02-I10 |
| XF-01 | F02-I11 |

## Itens

### F02-I01 · Criar evento válido
- Quando: o organizador A envia os dados válidos.
- Então: é levado à página de gestão do evento, e o banco tem `price_cents = 10000`, `capacity = 2` e o início no instante digitado em `-03:00`.

### F02-I02 · Início no passado é rejeitado na criação
- Quando: A tenta criar com a data de ontem.
- Então: responde 422 com mensagem, e a contagem de eventos não muda.

### F02-I03 · Outros dados inválidos são rejeitados
- Quando: A tenta criar com nome vazio; local vazio; lotação `0`, `-1`, `1.5` e `abc`; preço `0`, `-5` e `abc`; data inexistente (30 de fevereiro).
- Então: cada tentativa responde 422 com mensagem, e nenhum evento é criado.

### F02-I04 · Rascunho fica fora da vitrine
- Dado: evento recém-criado e não publicado.
- Quando: um visitante abre `/` e `/eventos/<id>`.
- Então: a vitrine não traz o nome, e o endereço público responde 404. No banco, `status = 'draft'`.

### F02-I05 · Publicado aparece na vitrine
- Quando: A publica o evento e um visitante sem cookie abre `/`.
- Então: aparecem nome, início, local e preço `R$ 100,00`, e `/eventos/<id>` responde 200.

### F02-I06 · Edição inválida não grava
- Quando: A edita um evento publicado com a data de ontem e, depois, com preço `0`.
- Então: as duas respondem 422 com mensagem, e a linha no banco continua igual.

### F02-I07 · Edição válida grava
- Quando: A muda nome, local, início, lotação para 3 e preço para `150,00`.
- Então: a gestão e a vitrine mostram os valores novos.

### F02-I08 · Página de gestão com endereço próprio
- Dado: dois eventos de A.
- Então: cada um tem um endereço diferente, que aberto direto mostra o próprio evento, o formulário de edição e, se for rascunho, a publicação. Publicar um evento já publicado responde 409.

### F02-I09 · Lista só com os próprios eventos
- Quando: B abre `/organizador`.
- Então: nenhum evento de A aparece.

### F02-I10 · Endereço direto de evento alheio
- Dado: evento de A em rascunho.
- Quando: B faz `GET` na gestão e `POST` em editar e publicar; o participante e um visitante abrem a gestão.
- Então: B recebe 404 nos três, com corpo igual ao de um id inexistente; o participante recebe 403; o visitante vai para o login. Nenhuma resposta traz dado do evento, e a linha no banco não muda.

### F02-I11 · Evento ligado à conta da seed
- Quando: o organizador A da seed cria um evento.
- Então: `organizer_id` é o id da conta de A, A o vê em `/organizador` depois de sair e entrar de novo, e B não o vê.
