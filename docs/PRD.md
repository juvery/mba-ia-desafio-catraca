# PRD: Catraca

Venda de ingressos para eventos pequenos: vitrine, compra com pagamento assíncrono, API de parceiros, check-in, cancelamento e painel.

Este documento liga as features umas às outras. Os detalhes técnicos ficam na spec de cada feature, e o que será verificado fica no contrato. As regras R01 a R13 são as do brief da fundadora e estão resumidas na seção 3.

## 1. Problema

A primeira versão foi montada feature a feature e cada uma funcionava isolada. Juntas, falhavam:

- evento cancelado continuava deixando gente entrar;
- o painel somava estorno como receita;
- num pico de vendas, um evento de 100 lugares vendeu 112 ingressos.

O objetivo deste MVP é que as regras valham **no encontro** das features. Por isso, cada dependência tem ao menos um critério de integração (seção 7).

## 2. Quem usa

| Ator | Como chega | O que faz |
|---|---|---|
| Visitante | sem login | vê a vitrine |
| Participante | cria a própria conta | compra e acompanha os próprios ingressos |
| Organizador | conta criada pela seed | cria e opera os próprios eventos |
| Parceiro | sistema externo com chave | vende e consulta ingressos pela API |

## 3. Regras de negócio

| Regra | Resumo |
|---|---|
| R01 | Evento tem nome, início, local, lotação inteira (mínimo 1) e preço maior que zero. O início está no futuro ao criar e ao editar. |
| R02 | Todo evento nasce rascunho. Só publicado e não cancelado aparece na vitrine e na API e aceita compra. |
| R03 | A lotação nunca fica abaixo das vagas ocupadas. Preço novo vale só para compras posteriores. |
| R04 | Cada evento tem página de gestão com URL própria: editar, publicar, cancelar, check-in e painel. |
| R05 | Ocupadas = pendentes + confirmados. Disponíveis = lotação − ocupadas; em evento cancelado, zero. |
| R06 | Uma compra é um ingresso, da vitrine ou da API. Nasce pendente, já ocupa vaga e responde sem esperar o gateway. |
| R07 | Sem vaga, a compra é recusada (`Ingressos esgotados` na vitrine, `sold_out` na API). Ocupadas nunca passam da lotação, nem com compras simultâneas. |
| R08 | Aprovação do gateway confirma o ingresso; recusa o torna recusado e libera a vaga. |
| R09 | Cada ingresso tem código único. "Meus ingressos" mostra evento, status e código. |
| R10 | O check-in responde com a primeira situação verdadeira de uma lista ordenada de cinco mensagens. |
| R11 | Cancelar um evento publicado é irreversível. Em até 10 s, confirmados viram estornados e pendentes viram cancelados; resposta tardia do gateway não muda nada. |
| R12 | O painel mostra confirmados, pendentes, check-ins, vagas disponíveis, receita e estornados, somando vitrine e API. |
| R13 | O organizador só vê e opera os próprios eventos, inclusive pelo endereço direto. Participante e visitante não entram na área de organizador. |

Status do ingresso, com o rótulo da interface e o valor na API: pendente (`pending`), confirmado (`confirmed`), recusado (`declined`), cancelado (`cancelled`), estornado (`refunded`). Ter feito check-in não é status: é a informação `checkedIn`.

### Decisões sobre pontos em que o brief é omisso

- **Evento que já começou:** continua à venda e aceitando check-in enquanto estiver publicado. O brief só exige data futura ao criar e ao editar.
- **Publicar rascunho cujo início já passou:** é aceito, pelo mesmo motivo.
- **Cancelar rascunho:** é recusado. R11 fala em cancelar evento publicado.
- **Organizador comprando:** é recusado na vitrine. R06 dá a compra ao participante e ao parceiro.
- **Evento de outro organizador:** responde igual a evento inexistente (404), para não revelar que ele existe.
- **Fuso:** todas as datas são de `America/Sao_Paulo`, com offset `-03:00`.

## 4. Features

### F01 · Contas e acesso

- **Provê:** cadastro de participante, login, logout, sessão com identidade e papel (`participant` ou `organizer`), guardas de acesso por papel, mensagem de uso único entre páginas e as três contas da seed.
- **Consome:** nada além da base do projeto.

### F02 · Eventos

- **Provê:** o modelo de evento com estados `draft`, `published` e `cancelled`; criação, edição e publicação; vitrine e página pública; página de gestão com URL própria, guarda de dono e pontos de encaixe para outras features.
- **Consome:** de F01, a sessão do organizador e a guarda de papel.

### F03 · Compra e pagamento

- **Provê:** a compra de um ingresso como serviço único para qualquer canal, com reserva atômica de vaga; o modelo de ingresso; a contagem de vagas; o gateway simulado e a aplicação assíncrona da resposta; a compra na vitrine e "Meus ingressos".
- **Consome:** de F01, o participante logado; de F02, o evento à venda e a edição de evento.

### F04 · API de parceiros

- **Provê:** as três rotas do contrato fixo, autenticadas por chave.
- **Consome:** de F02, os eventos à venda; de F03, a compra, as vagas e o ingresso.

### F05 · Check-in

- **Provê:** a validação do código na página de gestão e o registro da entrada.
- **Consome:** de F02, a página de gestão e a guarda de dono; de F03, o ingresso, o código e o status.

### F06 · Cancelamento

- **Provê:** a transição irreversível do evento para `cancelled` e o destino dos ingressos.
- **Consome:** de F02, o evento, a página de gestão e a guarda de dono; de F03, os ingressos e a regra de que o gateway só altera ingresso pendente.

### F07 · Painel

- **Provê:** os seis números do evento na página de gestão.
- **Consome:** de F02, a página de gestão e a lotação; de F03, ingressos e preço pago; de F04, as vendas da API; de F05, as entradas; de F06, os estornos.

## 5. Grafo de dependências

```mermaid
graph LR
  F01[F01 Contas] --> F02[F02 Eventos]
  F01 --> F03[F03 Compra]
  F02 --> F03
  F02 --> F04[F04 API de parceiros]
  F03 --> F04
  F02 --> F05[F05 Check-in]
  F03 --> F05
  F02 --> F06[F06 Cancelamento]
  F03 --> F06
  F02 --> F07[F07 Painel]
  F03 --> F07
  F04 --> F07
  F05 --> F07
  F06 --> F07
```

A tabela abaixo é a versão que o gate de artefatos lê.

| Feature | Depende de | Wave |
|---|---|---|
| F01 | — | 1 |
| F02 | F01 | 2 |
| F03 | F01, F02 | 3 |
| F04 | F02, F03 | 4 |
| F05 | F02, F03 | 4 |
| F06 | F02, F03 | 4 |
| F07 | F02, F03, F04, F05, F06 | 5 |

## 6. Waves

- **Wave 1:** F01.
- **Wave 2:** F02.
- **Wave 3:** F03.
- **Wave 4, em paralelo:** F04, F05 e F06, cada uma em branch e worktree próprios, integradas por PR.
- **Wave 5:** F07.

F04, F05 e F06 não dependem uma da outra para serem construídas, porque o estado `cancelled` do evento vem de F02 e o modelo do ingresso vem de F03. Mas elas se encontram no produto. Os critérios `XW` da seção 7 cobrem esse encontro. A integração segue a ordem F04, F05, F06, e quem integra depois traz a main para a própria branch e prova os critérios com quem já entrou.

## 7. Critérios de aceite

Formato: identificador, regras cobertas e o que precisa ser verdade.

### F01 · Contas e acesso

- **F01-C1** (R13): uma pessoa cria conta com nome, e-mail e senha pela interface, entra já logada e sempre com o papel de participante, mesmo que o formulário enviado tente informar outro papel.
- **F01-C2** (R13): cadastro com campo vazio, e-mail mal formado ou e-mail já usado é rejeitado com mensagem, sem criar conta.
- **F01-C3** (R13): quem tem conta entra e sai. Credencial errada recebe a mesma mensagem, exista ou não o e-mail. Depois de sair, a sessão antiga não vale mais.
- **F01-C4** (R13): a seed cria dois organizadores e um participante, e rodar de novo não dá erro nem duplica contas.
- **F01-C5** (R13): visitante que abre a área de organizador é levado ao login, e participante recebe 403.
- **F01-C6** (R13): a senha é guardada só como hash, e o cookie de sessão é `HttpOnly`.

### F02 · Eventos

- **F02-C1** (R01): o organizador cria evento com os cinco dados válidos. Nome ou local vazio, início no passado, lotação menor que 1 ou não inteira e preço zero, negativo ou inválido são rejeitados com mensagem, sem criar evento.
- **F02-C2** (R02): evento recém-criado é rascunho, não aparece na vitrine e o endereço público dele responde 404.
- **F02-C3** (R02): evento publicado aparece na vitrine para visitante sem login, com nome, início, local e preço.
- **F02-C4** (R01): editar aplica as mesmas validações. Início no passado é rejeitado e mantém os dados anteriores; edição válida é gravada.
- **F02-C5** (R04): cada evento tem página de gestão em endereço próprio, com edição e publicação.
- **F02-C6** (R13): a lista do organizador só traz os eventos dele. Abrir, editar ou publicar pelo endereço direto um evento de outro organizador responde 404, sem nenhum dado do evento.

### F03 · Compra e pagamento

- **F03-C1** (R05, R06): a compra na vitrine responde em menos de 2 segundos mesmo com cartão lento, nasce pendente e já ocupa vaga.
- **F03-C2** (R05, R08): com cartão de final 0001 o ingresso fica confirmado em até 5 segundos. Com 0002 ou outro final qualquer fica recusado, e a vaga volta.
- **F03-C3** (R08): com os finais 0003 e 0004 a resposta chega entre 30 e 40 segundos, aprovando e recusando, respectivamente.
- **F03-C4** (R06): cartão sem exatamente 16 dígitos é rejeitado antes de criar ingresso, sem ocupar vaga.
- **F03-C5** (R07): sem vaga, a página do evento exibe `Ingressos esgotados` no lugar da compra, e uma tentativa enviada mesmo assim recebe a mesma mensagem.
- **F03-C6** (R05, R07): 30 compras simultâneas num evento de lotação 5 resultam em exatamente 5 aceitas, repetido em pelo menos 10 eventos novos.
- **F03-C7** (R09): cada ingresso tem código único, e "Meus ingressos" mostra evento, status e código só dos ingressos do próprio participante.
- **F03-C8** (R08): pagamento pendente sobrevive a reinício da aplicação e é resolvido depois dele.

### F04 · API de parceiros

- **F04-C1** (R02): as três rotas, sem chave ou com chave errada, respondem 401 `unauthorized`, antes de qualquer outra validação.
- **F04-C2** (R02, R05): a listagem traz só eventos à venda, com `id`, `name`, `startsAt`, `priceCents` e `availableSeats`.
- **F04-C3** (R06, R09): a compra responde 202 com `ticketId`, `code` e `status` `pending`, sem esperar o gateway.
- **F04-C4** (R02, R06, R07): os erros seguem a ordem 422 `invalid_request`, 404 `event_not_available`, 409 `sold_out`.
- **F04-C5** (R08, R09): a consulta devolve `ticketId`, `code`, `eventId`, `status` e `checkedIn`; ingresso inexistente responde 404 `ticket_not_found`.
- **F04-C6** (R07): em duas rodadas, cada uma num evento novo de lotação 5, 30 compras HTTP simultâneas resultam em 5 respostas 202 e 25 respostas 409.

### F05 · Check-in

- **F05-C1** (R10): código inexistente ou de outro evento exibe `Ingresso inválido para este evento`.
- **F05-C2** (R10): em evento cancelado, código do próprio evento resulta em `Evento cancelado`, mesmo que o ingresso já tenha entrado.
- **F05-C3** (R10): ingresso do evento que não está confirmado exibe `Ingresso não confirmado`.
- **F05-C4** (R10): ingresso confirmado exibe `Entrada liberada` na primeira vez e `Ingresso já utilizado` nas seguintes.
- **F05-C5** (R10): dois check-ins simultâneos do mesmo código liberam exatamente uma entrada.
- **F05-C6** (R13): só o dono do evento faz check-in nele; para os demais organizadores a resposta é 404 e o ingresso não muda.
- **F05-C7** (R10): cada envio mostra o próprio resultado, uma vez, junto do código conferido, mesmo com envios simultâneos na mesma sessão.

### F06 · Cancelamento

- **F06-C1** (R11): o dono cancela evento publicado pela página de gestão. Rascunho não pode ser cancelado.
- **F06-C2** (R11): evento cancelado não pode ser editado, republicado nem cancelado de novo, nem por requisição direta, e a página de gestão deixa de oferecer essas ações.
- **F06-C3** (R11): em até 10 segundos, confirmados ficam estornados e pendentes ficam cancelados. Recusados não mudam.
- **F06-C4** (R08, R11): resposta do gateway que chega depois do cancelamento não muda o status de nenhum ingresso.
- **F06-C5** (R13): só o dono cancela; para os demais organizadores a resposta é 404 e o evento não muda.

### F07 · Painel

- **F07-C1** (R12): a página de gestão mostra Confirmados, Pendentes, Check-ins, Vagas disponíveis, Receita e Estornados, e cada número bate com os ingressos no banco.
- **F07-C2** (R03, R12): a receita soma o preço pago em cada compra. Mudar o preço não altera a receita das compras anteriores.
- **F07-C3** (R12): ingresso recusado ou cancelado não entra em nenhum dos números, nem na receita.
- **F07-C4** (R12, R13): o painel de um evento não aparece para outro organizador, participante ou visitante, e só conta ingressos daquele evento.

### Integração por dependência

Um critério `XF` prova que o que uma feature provê chega e funciona na que consome. O formato é `(consumidora ← provedora; regras)`.

- **XF-01** (F02 ← F01; R13): o organizador da seed entra, cria um evento e ele fica ligado à conta dele; o segundo organizador da seed não o vê.
- **XF-02** (F03 ← F01; R06, R09): o participante recém-cadastrado compra e vê o ingresso na própria conta; visitante é levado ao login e organizador não compra.
- **XF-03** (F03 ← F02; R02, R05): só evento publicado aceita compra na vitrine, e a página pública mostra as vagas disponíveis conforme a lotação do evento.
- **XF-04** (F03 ← F02; R03): na edição do evento, lotação menor que as vagas ocupadas é rejeitada, lotação igual ou maior é aceita, e o preço novo vale só para compras posteriores.
- **XF-05** (F04 ← F02; R01, R02): evento criado na área de organizador só aparece na API depois de publicado, com o mesmo nome, início e preço, e uma edição se reflete na listagem.
- **XF-06** (F04 ← F03; R05, R07, R08): vitrine e API disputam as mesmas vagas. Esgotar por um canal esgota no outro, e ingresso comprado na vitrine é consultável pela API.
- **XF-07** (F05 ← F02; R04, R10): o check-in acontece na página de gestão do evento, e código de ingresso de outro evento do mesmo organizador é inválido ali.
- **XF-08** (F05 ← F03; R08, R10): o mesmo ingresso recebe `Ingresso não confirmado` enquanto pendente e `Entrada liberada` depois da aprovação do gateway; ingresso recusado nunca entra.
- **XF-09** (F06 ← F02; R02, R11): evento cancelado sai da vitrine, e o endereço público dele responde 404.
- **XF-10** (F06 ← F03; R05, R07, R11): evento cancelado não aceita compra e tem zero vagas. Compras disputando com o cancelamento não deixam ingresso pendente nem confirmado.
- **XF-11** (F07 ← F02; R03, R05, R12): mudar a lotação na página de gestão muda as vagas disponíveis do painel.
- **XF-12** (F07 ← F03; R05, R08, R12): uma compra na vitrine aparece como pendente e depois passa a confirmada, com vagas e receita acompanhando.
- **XF-13** (F07 ← F04; R06, R12): vendas da API contam no painel como as da vitrine.
- **XF-14** (F07 ← F05; R10, R12): a entrada liberada soma um em Check-ins e não altera Confirmados nem Receita.
- **XF-15** (F07 ← F06; R11, R12): depois do cancelamento, o painel mostra Confirmados 0, Pendentes 0, Check-ins 0, Vagas disponíveis 0, Receita R$ 0,00 e Estornados igual ao total que estava confirmado, incluindo quem já tinha entrado.

### Integração dentro da wave paralela

- **XW-01** (F05 ← F04; R09, R10): código de ingresso vendido pela API entra no check-in, e a consulta na API passa a responder `checkedIn` `true`.
- **XW-02** (F06 ← F04; R02, R11): evento cancelado sai da listagem da API, compra responde 404 `event_not_available`, e os ingressos vendidos pela API aparecem como `refunded` ou `cancelled` na consulta.
- **XW-03** (F06 ← F05; R10, R11): depois do cancelamento, o check-in de um ingresso que estava confirmado resulta em `Evento cancelado`.

## 8. Fora de escopo

- Deploy e qualquer ambiente além do local.
- Gateway de pagamento real, e-mail e notificações.
- Aplicativo móvel e qualidade visual.
- Cadastro de organizador pelo produto.
- Mais de um ingresso por compra, mapa de assentos, e cancelamento ou transferência de ingresso pelo participante.
- Atualização em tempo real: recarregar a página basta.
- Recuperação de senha, edição de perfil e exclusão de conta.
- Exclusão de evento e mudança de dono.
