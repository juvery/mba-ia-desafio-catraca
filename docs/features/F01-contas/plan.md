# Plano F01 · Contas e acesso

1. Migração `010_accounts.sql`.
2. `src/shared/ids.ts` e `src/features/accounts/accounts.ts`: validação, cadastro, verificação de senha. Testes de validação e hash.
3. `src/features/accounts/session.ts`: criar, ler e apagar sessão, `request.user`, flash, guardas, origem e `sendPage`.
4. `src/features/accounts/routes.ts`: cadastro, entrar, sair e `/organizador` provisória. Registro em `src/app.ts`, com páginas de 403 e 404.
5. Seed com as três contas em `src/seed.ts`.
6. `test/accounts.test.ts` cobrindo F01-C1 a F01-C6, e `test/support/client.ts`: cliente com cookies (`login`, `get`, `post`) que as próximas features reusam.
7. Gates verdes.
