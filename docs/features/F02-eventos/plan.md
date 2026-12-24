# Plano F02 · Eventos

1. Migração `020_events.sql`.
2. `src/shared/money.ts` e `src/shared/dates.ts` com testes de borda (milhar, centavos, 30 de fevereiro, espaço comum no valor formatado).
3. `src/features/events/events.ts`: validação, criação, edição com trava, publicação e consultas. Testes.
4. `src/features/events/public-routes.ts`: vitrine e página pública.
5. `src/features/events/management.ts` e `organizer-routes.ts`: lista, criação, gestão por seções, edição e publicação. Substitui a `/organizador` provisória de F01.
6. `test/events.test.ts` cobrindo F02-C1 a F02-C6 e XF-01, inclusive `POST` direto em evento de outro dono.
7. Gates verdes.
