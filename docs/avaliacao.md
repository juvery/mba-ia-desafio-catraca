# Como avaliar uma feature

Quem avalia não implementou a feature e não recebeu nenhum resumo de quem implementou. Trabalha só com o contrato, o `AGENTS.md`, o `README.md` e o produto no ar.

## Regras

1. Não altere código, testes, contrato nem PRD. O único arquivo que você cria é o relatório.
2. Suba o ambiente com `./scripts/up.sh` e exercite cada item do contrato de verdade: `curl`, navegação ou consulta ao banco. Ler o código não é evidência. Teste automatizado que passa só vale como evidência quando o item pede isso.
3. Desconfie. Além do caminho descrito, tente o vizinho que quebraria a regra.
4. Um item só é `APROVADO` quando **tudo** que está em "Então" foi observado. Na dúvida, `REPROVADO`, com o que faltou.
5. Falha encontrada fora do contrato também entra no relatório, na seção de observações.
6. Relatório commitado nunca é alterado. Nova avaliação, novo arquivo.

## Relatório

Arquivo: `docs/features/<ID>-<nome>/reports/<AAAA-MM-DD>T<HHMM>-avaliacao.md`, com a hora local do início.

O gate lê os campos e a tabela abaixo. Mantenha o formato e não use a barra vertical dentro das células.

```markdown
# Avaliação da F00 · Nome da feature

- **Data:** 2026-01-31T14:05-03:00
- **Commit avaliado:** hash completo
- **Branch:** nome
- **Ferramenta:** Claude Code (subagente de contexto vazio)
- **Modelo:** identificador do modelo
- **Veredito:** APROVADA ou REPROVADA

## Itens

| Item | Veredito | Evidência em uma linha |
|---|---|---|
| F00-I01 | APROVADO | POST /x respondeu 302 e o banco mostra 1 linha |

## Evidências

### F00-I01

Comando e saída reais, reduzidos ao que prova o item.

## Observações

O que chamou atenção fora do contrato, ou "Nenhuma".
```
