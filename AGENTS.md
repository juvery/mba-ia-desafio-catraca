# Catraca: instruções para agentes

Venda de ingressos para eventos pequenos. Um processo Node com HTML renderizado no servidor e um PostgreSQL, tudo em Docker.

## Comandos

| Para | Comando |
|---|---|
| Subir tudo, com migrações e seed | `./scripts/up.sh` |
| Derrubar tudo (os dados ficam) | `./scripts/down.sh` |
| Derrubar e apagar os dados | `./scripts/down.sh --clean` |
| Rodar os gates | `./scripts/gates.sh` |
| Percorrer os passos 2 a 16 do Fluxo do avaliador no produto no ar (precisa de Node) | `node scripts/fluxo-avaliador.mjs` |
| Consultar o banco do produto no ar | `./scripts/sql.sh "SELECT ..."` |
| Arrumar formatação e lint | `npx biome check --write .` |

- O produto abre em `http://127.0.0.1:4700`. A API de parceiros usa o mesmo endereço.
- `up.sh` só volta quando o produto responde. Depois de mudar código, rode-o de novo.
- Os gates usam um banco próprio e descartável. Não tocam nos dados do produto.
- Em worktree, crie um `.env` na raiz dela com `CATRACA_PROJECT` e `CATRACA_PORT` próprios. Sem isso, os ambientes colidem.
- Credenciais da seed e chave de parceiro: [README.md](README.md#credenciais).

## Mapa dos artefatos

| Artefato | Onde |
|---|---|
| Regras, features, waves e critérios | [docs/PRD.md](docs/PRD.md) |
| Spec, plano e contrato de cada feature | `docs/features/<ID>-<nome>/` |
| Relatórios de avaliação | `docs/features/<ID>-<nome>/reports/` |
| Estado do projeto | [docs/state.json](docs/state.json) |
| Como avaliar uma feature | [docs/avaliacao.md](docs/avaliacao.md) |

Antes de mexer numa feature, leia a spec, o plano e o contrato dela e, no PRD, os critérios `XF` e `XW` que a citam.

## Mapa do código

| Caminho | O que é |
|---|---|
| `src/app.ts` | raiz de composição: registra as features |
| `src/config.ts` | único lugar que lê `process.env` |
| `src/db.ts` | pool e `withTransaction` |
| `src/http/` | `html` (escapa tudo) e layout |
| `src/features/<nome>/` | regra e SQL num arquivo, rotas em outro |
| `migrations/` | SQL aplicado em ordem de nome; nunca edite uma migração já mesclada |
| `test/` | testes contra PostgreSQL real, um banco por arquivo |

## Regras do projeto

1. **A regra vale no banco, não na tela.** Quem muda lotação, vaga, status ou evento abre transação e trava a linha do evento com `SELECT ... FOR UPDATE` **antes** de ler o que vai decidir. A contagem de vagas é outro comando, depois da trava; no mesmo comando ela lê dado velho.
2. **Ordem das travas:** evento primeiro, ingresso depois. Nunca o contrário.
3. **Status do ingresso só muda com condição no `UPDATE`** (`WHERE status = 'pending'`). Nunca leia, decida e grave em passos soltos.
4. **Dinheiro é inteiro em centavos.** O preço pago fica gravado no ingresso.
5. **Recurso de outro organizador responde 404**, igual a inexistente, em toda rota, inclusive nos `POST`.
6. **HTML só com a função `html`.** `raw` é proibido para qualquer dado.
7. **As mensagens do brief são literais.** Não mude acento, caixa nem pontuação.
8. **Número de cartão nunca é gravado nem registrado em log.** Só os 4 últimos dígitos.
9. TypeScript roda direto no Node, sem build: só sintaxe apagável (sem `enum`, sem propriedade em parâmetro de construtor) e imports com `.ts`.
10. Nada de dependência nova sem necessidade registrada na spec.
11. Toda regra nova tem teste que falha sem ela. Teste de concorrência repete várias rodadas.

## Fluxo de trabalho

1. Uma branch por feature: `feat/<id>-<nome>`. Commits pequenos, em português, no imperativo.
2. O implementador segue o plano, roda os gates e **não** se avalia.
3. Um agente de contexto novo avalia contra o contrato e grava um relatório.
4. Item reprovado volta para correção e gera **outro** relatório. Relatório commitado nunca é alterado; o gate reprova.
5. Com o último relatório todo aprovado, o PR é mesclado com merge commit e o `docs/state.json` é atualizado.
