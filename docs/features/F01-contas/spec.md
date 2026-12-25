# Spec F01 · Contas e acesso

Critérios no PRD: F01-C1 a F01-C6. Provê identidade e guarda para F02 e F03.

## Decisões

| Tema | Decisão | Alternativa descartada |
|---|---|---|
| Sessão | Token aleatório de 32 bytes no cookie `catraca_sid`; no banco fica só o SHA-256 dele. Expira em 7 dias. | JWT: não dá para invalidar no logout. |
| Senha | `scrypt` do `node:crypto`, sal por conta, comparação em tempo constante. | bcrypt/argon2: dependência nativa sem ganho aqui. |
| Papel | Coluna `role` (`participant` ou `organizer`). O cadastro grava `participant` fixo e ignora campos extras. | Papel vindo do formulário. |
| CSRF | Cookie `SameSite=Lax` e, em `POST`, recusa (403) quando o cabeçalho `Origin` existe e o host difere do `Host`. Sem `Origin`, segue. | Token por formulário: mais peças para o mesmo efeito num produto local. |
| Mensagem entre páginas | Coluna `flash` na sessão, lida e apagada na primeira página renderizada. | Mensagem na URL: reaparece ao recarregar e pode ser forjada, o que seria grave no check-in. |
| Aviso por envio | Tabela `notices`, com id aleatório no endereço e leitura por `DELETE ... RETURNING`, que exige a mesma sessão e o mesmo caminho. Usado quando dois envios da mesma sessão não podem se misturar (check-in). | Trocar o `flash` em todas as ações: nelas não há resultado a confundir. |
| Seed | `INSERT ... ON CONFLICT (email) DO UPDATE`, em toda subida, com ids fixos. | Seed só com banco vazio: não repara conta alterada. |

## Banco (`migrations/010_accounts.sql`)

- `users`: `id text PK` (prefixo `usr_`), `name`, `email` (minúsculo, único), `password_hash`, `role` com `CHECK`, `created_at`.
- `sessions`: `token_hash text PK`, `user_id FK ON DELETE CASCADE`, `flash text NULL`, `created_at`, `expires_at`.

## Banco (`migrations/040_notices.sql`)

- `notices`: `id text PK` (`avs_`), `token_hash FK sessions ON DELETE CASCADE`, `path`, `message`, `detail`, `created_at`. Um aviso por envio. Quem lê apaga no mesmo comando.

## Rotas

| Rota | Comportamento |
|---|---|
| `GET /cadastro`, `POST /cadastro` | Campos `name`, `email`, `password`. Sucesso cria a conta, abre sessão e vai para `/`. Erro responde 422 e reexibe o formulário com os valores, menos a senha. |
| `GET /entrar`, `POST /entrar` | Campos `email`, `password`, `next`. Sucesso vai para `next`; sem ele, organizador vai para `/organizador` e participante para `/`. Erro responde 401 com `E-mail ou senha inválidos.` |
| `POST /sair` | Apaga a sessão no banco e o cookie, vai para `/`. |
| `GET /organizador` | Provisória nesta feature: página vazia protegida. F02 assume a rota. |

- `next` só aceita caminho local: começa com `/`, não com `//` nem `/\`.
- Senha: de 6 a 200 caracteres. Nome: até 120. E-mail: formato `x@y.z`, até 254, sem diferenciar maiúsculas.
- Credencial errada gasta o mesmo cálculo de hash, exista ou não a conta.

## O que as outras features usam

```ts
// src/features/accounts/session.ts
type SessionUser = { id: string; name: string; email: string; role: 'participant' | 'organizer' };
request.user: SessionUser | null            // preenchido num hook, para toda página HTML
requireOrganizer, requireParticipant        // preHandler: visitante -> 302 /entrar?next=...; papel errado -> 403
setFlash(request, message): Promise<void>    // um só por sessão: o seguinte substitui o anterior
redirectWithNotice(request, reply, { path, message, detail })  // aviso próprio do envio, em ?aviso=<id>
sendPage(request, reply, { title, body, status? })  // layout com menu conforme o papel e o flash
```

- `src/shared/ids.ts`: `newId(prefix)`, aleatório e seguro para URL. O prefixo vem com o sublinhado, ex.: `newId('usr_')`.
- As rotas de `/api/partner` (F04) não usam cookie: o hook de sessão e o de origem ficam num plugin que envolve só as páginas HTML.
- Menu: visitante vê Entrar e Criar conta; participante vê Meus ingressos e Sair; organizador vê Meus eventos e Sair. `/meus-ingressos` só passa a existir em F03.
- 403 e 404 das páginas HTML usam o layout, com mensagem em português.

## Contas da seed

| Conta | E-mail | Senha |
|---|---|---|
| Organizador A | `organizador.a@catraca.local` | `catraca-a` |
| Organizador B | `organizador.b@catraca.local` | `catraca-b` |
| Participante | `participante@catraca.local` | `catraca-p` |
