# Catraca

Venda de ingressos para eventos pequenos: vitrine, compra com pagamento assíncrono, API de parceiros, check-in, cancelamento e painel. O produto foi construído por agentes, a partir de um PRD, com cada feature avaliada por um agente que não a implementou.

## Como rodar

Pré-requisitos: Linux ou macOS (no Windows, WSL), Git e Docker com o Compose v2. Nada mais precisa estar instalado.

| Para | Comando |
|---|---|
| Subir tudo, com a seed carregada | `./scripts/up.sh` |
| Derrubar tudo | `./scripts/down.sh` |
| Rodar os gates | `./scripts/gates.sh` |

- A subida só termina quando o produto responde. A primeira baixa as imagens e demora mais.
- Derrubar mantém os dados num volume. `./scripts/down.sh --clean` apaga também os dados.
- Os gates conferem tipos, lint, rastreabilidade dos artefatos e testes automatizados, num banco próprio e descartável.
- Se a porta 4700 estiver ocupada: `CATRACA_PORT=4800 ./scripts/up.sh`.

## Endereços

| O quê | Onde |
|---|---|
| Produto (`$WEB`) | `http://127.0.0.1:4700` |
| API de parceiros (`$API`) | `http://127.0.0.1:4700` (rotas em `/api/partner`) |

## Credenciais

| Conta | E-mail | Senha |
|---|---|---|
| Organizador A | `organizador.a@catraca.local` | `catraca-a` |
| Organizador B | `organizador.b@catraca.local` | `catraca-b` |
| Participante | `participante@catraca.local` | `catraca-p` |

Chave de parceiro (`$KEY`), no cabeçalho `X-Api-Key`: `catraca-parceiro-local`

São valores de desenvolvimento, só para o ambiente local.

## Mapa dos artefatos

- [AGENTS.md](AGENTS.md): porta de entrada dos agentes, com comandos, regras do projeto e mapa.
- [docs/PRD.md](docs/PRD.md): features, o que cada uma provê e consome, grafo, waves, critérios e fora de escopo.
- [docs/state.json](docs/state.json): status de cada feature e caminho do relatório mais recente.
- [docs/avaliacao.md](docs/avaliacao.md): como o avaliador trabalha e o formato do relatório.

| Feature | Wave | Spec | Plano | Contrato | Relatórios | PR |
|---|---|---|---|---|---|---|
| F01 Contas e acesso | 1 | [spec](docs/features/F01-contas/spec.md) | [plano](docs/features/F01-contas/plan.md) | [contrato](docs/features/F01-contas/contract.md) | [pasta](docs/features/F01-contas/reports) | [1](https://github.com/juvery/mba-ia-desafio-catraca/pull/1) |
| F02 Eventos | 2 | [spec](docs/features/F02-eventos/spec.md) | [plano](docs/features/F02-eventos/plan.md) | [contrato](docs/features/F02-eventos/contract.md) | [pasta](docs/features/F02-eventos/reports) | [2](https://github.com/juvery/mba-ia-desafio-catraca/pull/2) |
| F03 Compra e pagamento | 3 | [spec](docs/features/F03-compra/spec.md) | [plano](docs/features/F03-compra/plan.md) | [contrato](docs/features/F03-compra/contract.md) | [pasta](docs/features/F03-compra/reports) | [3](https://github.com/juvery/mba-ia-desafio-catraca/pull/3) |
| F04 API de parceiros | 4 | [spec](docs/features/F04-api-parceiros/spec.md) | [plano](docs/features/F04-api-parceiros/plan.md) | [contrato](docs/features/F04-api-parceiros/contract.md) | [pasta](docs/features/F04-api-parceiros/reports) | [4](https://github.com/juvery/mba-ia-desafio-catraca/pull/4) |
| F05 Check-in | 4 | [spec](docs/features/F05-checkin/spec.md) | [plano](docs/features/F05-checkin/plan.md) | [contrato](docs/features/F05-checkin/contract.md) | [pasta](docs/features/F05-checkin/reports) | [5](https://github.com/juvery/mba-ia-desafio-catraca/pull/5) e [8](https://github.com/juvery/mba-ia-desafio-catraca/pull/8) |
| F06 Cancelamento | 4 | [spec](docs/features/F06-cancelamento/spec.md) | [plano](docs/features/F06-cancelamento/plan.md) | [contrato](docs/features/F06-cancelamento/contract.md) | [pasta](docs/features/F06-cancelamento/reports) | [6](https://github.com/juvery/mba-ia-desafio-catraca/pull/6) |
| F07 Painel | 5 | [spec](docs/features/F07-painel/spec.md) | [plano](docs/features/F07-painel/plan.md) | [contrato](docs/features/F07-painel/contract.md) | [pasta](docs/features/F07-painel/reports) | [7](https://github.com/juvery/mba-ia-desafio-catraca/pull/7) |

### Wave paralela

F04, F05 e F06 foram implementadas ao mesmo tempo por três agentes, cada um com branch, worktree, projeto Docker e porta próprios, e integradas à main por PR nessa ordem. O primeiro commit de cada PR é anterior ao último commit dos outros dois:

| PR | Primeiro commit | Último commit |
|---|---|---|
| [4 · API de parceiros](https://github.com/juvery/mba-ia-desafio-catraca/pull/4/commits) | 24/12/2026 08:57:15 | 24/12/2026 09:06:37 |
| [5 · Check-in](https://github.com/juvery/mba-ia-desafio-catraca/pull/5/commits) | 24/12/2026 08:59:38 | 24/12/2026 09:20:57 |
| [6 · Cancelamento](https://github.com/juvery/mba-ia-desafio-catraca/pull/6/commits) | 24/12/2026 08:59:10 | 24/12/2026 09:27:51 |

Quem integrou depois trouxe para a própria branch o que já estava pronto e provou o encontro das features antes de ser avaliado (critérios `XW` do PRD).

## Decisões

### Stack

Node 24 com TypeScript, Fastify, HTML renderizado no servidor e PostgreSQL 17, em dois containers.

- **PostgreSQL**, porque as regras difíceis do brief são de concorrência, e a trava de linha resolve todas no mesmo lugar.
- **HTML no servidor**, sem JavaScript no navegador: as mensagens exatas do brief podem ser conferidas com `curl`, por pessoa ou por agente.
- **TypeScript sem build**: o Node 24 executa os arquivos direto. São quatro dependências de produção: `fastify`, `@fastify/cookie`, `@fastify/formbody` e `pg`.

### Como a lotação é garantida sob concorrência (R07)

Vitrine e API chamam a mesma função, `purchaseTicket`. Ela abre uma transação e:

1. trava a linha do evento com `SELECT ... FOR UPDATE`, o que põe em fila as compras do mesmo evento;
2. conta os ingressos pendentes e confirmados em **outro comando**, depois da trava;
3. só então insere o ingresso, ou recusa.

O passo 2 precisa ser um comando separado. Em `READ COMMITTED`, quem conta no mesmo comando que esperou a trava lê a foto antiga e vende a mais. Edição de lotação, check-in e cancelamento usam a mesma trava.

A prova está nos gates: 30 compras simultâneas em cada um de 10 eventos de lotação 5, sempre com 5 aceitas. Com a trava removida, o mesmo teste vende de 12 a 22 ingressos por evento, e oito testes reprovam.

### Resposta assíncrona do gateway

A compra grava o ingresso pendente e o pagamento na mesma transação e responde na hora. O simulador já devolve o resultado e o instante em que ele passa a valer. Um worker no mesmo processo procura, a cada 200 ms, pagamentos vencidos e aplica o resultado com `UPDATE ... WHERE status = 'pending'`.

- **Reinício:** o que está pendente fica no banco e é resolvido quando a aplicação volta.
- **Cancelamento:** se o evento foi cancelado antes, o ingresso não está mais pendente, e a resposta tardia não muda nada.
- **Faixas:** cartões rápidos respondem entre 2 e 4 segundos e os lentos entre 31 e 38, dentro do que o brief pede. Os testes automatizados usam milissegundos (`GATEWAY_FAST_MS` e `GATEWAY_SLOW_MS`).

### Como a avaliação foi isolada do implementador

- Cada feature foi implementada por um subagente (a F01 teve ainda um ajuste pequeno do orquestrador, antes da avaliação) e avaliada por outro, criado do zero, sem o histórico nem o resumo do primeiro. O avaliador recebe o contrato, o `AGENTS.md` e o produto no ar, e não pode alterar código.
- Cada avaliação é um arquivo novo, com commit avaliado, modelo, veredito e evidência por item. O gate reprova se um relatório commitado mudar.
- A F05 foi reprovada na primeira avaliação. O item F05-I10 pedia o campo de check-in também em evento cancelado, o que contradiz a R10. O contrato foi corrigido e um terceiro agente refez a avaliação inteira.
- Depois da entrega da main, uma revisão externa achou um defeito que essas avaliações não pegaram: com duas abas da mesma sessão, uma podia mostrar o resultado do check-in da outra. O contrato só testava envios simultâneos com uma sessão para cada um. O critério F05-C7 e o item F05-I13 foram acrescentados, cada envio passou a ter o próprio aviso e a F05 foi avaliada de novo ([PR 8](https://github.com/juvery/mba-ia-desafio-catraca/pull/8)). Os três relatórios da F05 estão no repositório.

### O que os gates conferem

`./scripts/gates.sh` roda a verificação de tipos, o lint, os testes contra PostgreSQL real e a rastreabilidade dos artefatos: toda regra citada em critério, toda dependência com critério de integração, todo critério mapeado em contrato, todo relatório mais recente aprovado e apontado pelo `docs/state.json`.

`node scripts/fluxo-avaliador.mjs` percorre os passos 2 a 16 do Fluxo do avaliador no produto no ar, em cerca de 1 minuto.
