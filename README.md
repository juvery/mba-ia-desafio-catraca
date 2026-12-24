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

- [AGENTS.md](AGENTS.md): porta de entrada dos agentes.
- [docs/PRD.md](docs/PRD.md): features, grafo, waves e critérios.
- [docs/features](docs/features): uma pasta por feature, com spec, plano, contrato e relatórios.
- [docs/state.json](docs/state.json): estado do projeto.
