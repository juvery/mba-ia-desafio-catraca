# Plano F06 · Cancelamento

1. Commit inicial: `src/features/cancellation/cancellation.ts` com a transação e o teste do destino de cada status.
2. Testes de corrida: cancelamento contra compras simultâneas e contra o worker do gateway, em várias rodadas.
3. `src/features/cancellation/routes.ts`: rota, seção na gestão e registro em `src/app.ts`. Conferir que edição e publicação de evento cancelado respondem 409 e somem da página.
4. `test/cancellation.test.ts` cobrindo F06-C1 a F06-C5, XF-09 e XF-10.
5. Depois de F04 e F05 entrarem na main: trazer a main para a branch, resolver conflitos e cobrir XW-02 e XW-03.
6. Gates verdes e PR.
