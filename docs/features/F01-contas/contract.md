# Contrato F01 · Contas e acesso

## Pré-requisitos

- Produto no ar por `./scripts/up.sh`. Credenciais da seed no `README.md` ou em `spec.md`.
- `curl` com arquivo de cookies (`-c` e `-b`) ou navegador. Banco por `./scripts/sql.sh`.
- Gates: `./scripts/gates.sh` passa no commit avaliado.

## Mapeamento

| Critério | Itens |
|---|---|
| F01-C1 | F01-I01, F01-I02 |
| F01-C2 | F01-I03, F01-I04 |
| F01-C3 | F01-I05, F01-I06, F01-I07 |
| F01-C4 | F01-I08, F01-I09 |
| F01-C5 | F01-I10, F01-I11 |
| F01-C6 | F01-I12, F01-I13 |

## Itens

### F01-I01 · Cadastro entra logado como participante
- Dado: um e-mail ainda não usado.
- Quando: `POST /cadastro` com `name`, `email` e `password` válidos.
- Então: redireciona para `/`, a página seguinte mostra a opção de sair e o banco tem a conta com `role = 'participant'`.

### F01-I02 · Papel enviado no formulário é ignorado
- Quando: `POST /cadastro` válido com o campo extra `role=organizer`.
- Então: a conta criada é `participant` e `GET /organizador` responde 403.

### F01-I03 · Dados inválidos não criam conta
- Quando: `POST /cadastro` com nome vazio; com e-mail `abc`; com senha vazia.
- Então: cada um responde 422 com mensagem, e a contagem de `users` não muda.

### F01-I04 · E-mail repetido é recusado
- Quando: `POST /cadastro` com e-mail já cadastrado, inclusive trocando maiúsculas.
- Então: responde 422 com mensagem e continua existindo uma conta só.

### F01-I05 · Entrar com conta existente
- Quando: `POST /entrar` com a conta de participante e com a de organizador da seed.
- Então: os dois entram; o organizador é levado a `/organizador`, que responde 200.

### F01-I06 · Credencial errada não revela se a conta existe
- Quando: `POST /entrar` com senha errada de conta real e com e-mail inexistente.
- Então: os dois respondem 401 com `E-mail ou senha inválidos.` e nenhum abre sessão.

### F01-I07 · Sair invalida a sessão no servidor
- Dado: uma sessão aberta, com o cookie copiado.
- Quando: `POST /sair` e depois `GET /organizador` com o cookie copiado.
- Então: a resposta é o redirecionamento de visitante para o login.

### F01-I08 · Contas da seed
- Então: o banco tem os dois organizadores e o participante da spec, e as três credenciais entram.

### F01-I09 · Seed repetida
- Quando: `./scripts/down.sh` e `./scripts/up.sh`.
- Então: sobe sem erro, continuam sendo dois organizadores e as credenciais funcionam.

### F01-I10 · Visitante na área de organizador
- Quando: `GET /organizador` sem cookie.
- Então: redireciona para `/entrar`, e depois do login de organizador volta para `/organizador`. Um `next` externo (`//exemplo.com`) não é seguido.

### F01-I11 · Participante na área de organizador
- Quando: `GET /organizador` com sessão de participante.
- Então: responde 403.

### F01-I12 · Senha só como hash
- Então: `password_hash` não contém a senha em nenhuma conta, e duas contas com a mesma senha têm hashes diferentes.

### F01-I13 · Cookie protegido
- Então: o `Set-Cookie` da sessão tem `HttpOnly` e `SameSite=Lax`, e o valor do cookie não aparece em claro em `sessions`.
