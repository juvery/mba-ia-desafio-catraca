# Plano F03 · Compra e pagamento

1. Migração `030_tickets.sql`.
2. `src/features/purchases/gateway.ts`: interface, simulador e testes das cinco situações de cartão e das faixas.
3. `src/features/purchases/purchases.ts`: contagem de vagas, compra com trava, consultas. Primeiro o teste de concorrência que falha com a versão ingênua.
4. `src/features/purchases/payment-worker.ts`: aplicação do resultado, idempotente, e retomada depois de reinício.
5. Lotação e preço na edição do evento (XF-04).
6. Rotas: compra, "Meus ingressos", vagas na vitrine e na página do evento. Seção de gestão não é desta feature.
7. `test/purchases.test.ts` cobrindo F03-C1 a F03-C8 e XF-02 a XF-04, com 10 rodadas da rajada.
8. Gates verdes.
