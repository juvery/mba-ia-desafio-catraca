# Plano F05 · Check-in

1. Commit inicial: `src/features/checkin/checkin.ts` com os cinco resultados e o teste de cada situação e da precedência.
2. Teste de dois check-ins simultâneos, em várias rodadas.
3. `src/features/checkin/routes.ts`: rota, seção na gestão e registro em `src/app.ts`.
4. `test/checkin.test.ts` cobrindo F05-C1 a F05-C6, XF-07 e XF-08.
5. Depois de F04 entrar na main: trazer a main para a branch, resolver conflitos e cobrir XW-01.
6. Gates verdes e PR.
7. Correção do aviso (F05-C7): primeiro os testes de vários envios na mesma sessão, que falham com `setFlash`; depois a tabela `notices`, `redirectWithNotice` e o código conferido na página. Nova avaliação e PR próprio.
