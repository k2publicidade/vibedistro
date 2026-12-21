# VibeDistro — Runbook de Deploy (Render + Vercel + Supabase + Upstash + R2)

Este runbook assume que voce ira **executar os comandos pessoalmente** no seu
terminal. Siga na ordem: cada passo depende do anterior.

Repo: `https://github.com/k2publicidade/vibedistro` (branch `main`)
Web alvo: `https://vibedistro.vercel.app`

---

## Passo 0 — Pre-requisitos (instalar uma vez)

```bash
# Node 20+ e npm 10+
node -v && npm -v

# CLIs
npm i -g vercel@latest
# Render nao precisa CLI — deploy e via blueprint no dashboard
# Prisma ja esta no repo via npx
```

Garanta que o repo esta atualizado:

```bash
cd /caminho/para/vibedistro
git pull origin main
```

---

## Passo 1 — Cloudflare R2 (criar bucket + credenciais)

1. Acesse https://dash.cloudflare.com -> **R2 Object Storage** -> **Create bucket**
   - Name: `vibedistro-assets`
   - Location: `Automatic`
   - Default storage class: `Standard`
   - Clique **Create bucket**.
2. Abra o bucket -> aba **Settings** -> secao **Public access**:
   - Em **R2.dev subdomain**, clique **Allow Access** e confirme.
   - Copie a URL que aparece (algo como `https://pub-<hash>.r2.dev`).
3. Menu lateral R2 -> **Manage R2 API Tokens** -> **Create API Token**:
   - Token name: `vibedistro-api`
   - Permissions: **Object Read & Write**
   - Specify bucket: `vibedistro-assets`
   - TTL: **Forever**
   - Clique **Create API Token**.
   - Copie: **Access Key ID**, **Secret Access Key**, **Endpoint for S3 clients**.
4. Guarde (vai colar na Render e no `.env.production`):

```
STORAGE_PROVIDER=r2
STORAGE_ENDPOINT=https://<ACCOUNT_ID>.r2.cloudflarestorage.com
STORAGE_REGION=auto
STORAGE_BUCKET=vibedistro-assets
STORAGE_ACCESS_KEY_ID=<...>
STORAGE_SECRET_ACCESS_KEY=<...>
STORAGE_PUBLIC_URL=https://pub-<hash>.r2.dev
```

5. Validar com CLI (opcional):

```bash
# Precisa do aws-cli instalado
aws --endpoint-url=https://<ACCOUNT_ID>.r2.cloudflarestorage.com \
    s3 ls s3://vibedistro-assets \
    --region auto \
    --profile r2   # configure r2 antes com aws configure --profile r2
```

---

## Passo 2 — Banco (Supabase)

Pegue a senha em Supabase -> Settings -> Database. Rode o
schema push de onde voce estiver (sua maquina), apontando pro banco remoto:

```bash
cd /caminho/para/vibedistro

export DATABASE_URL='postgresql://postgres:<SENHA>@db.<REF>.supabase.co:5432/postgres'

# Generate Prisma client (local)
npx -w packages/database prisma generate

# Push schema para Supabase (cria todas as tabelas)
npx -w packages/database prisma db push --skip-generate

# Seed: permissoes, papeis, tenant e admin. Fora do banco local a senha e
# obrigatoria (12+ caracteres); rodar de novo troca a senha do admin.
SEED_ADMIN_PASSWORD='<senha nova>' npm run db:seed
```

**Verificar:** abra Supabase Dashboard -> Table Editor. Deve ver `User`,
`Tenant`, `Artist`, `Release`, `Track`, etc.

Se aparecer `P1001: Cannot reach database`, confirme porta **5432**
(Session) e que a senha no URL esta URL-encoded (`@` = `%40`).

---

## Passo 3 — Render (API NestJS)

1. Acesse https://dashboard.render.com -> **New** -> **Blueprint**.
2. **Connect a repository** -> autorize GitHub -> escolha `k2publicidade/vibedistro`.
3. Render detecta o `render.yaml` na raiz. Clique **Apply**.
4. Render ira pedir os secrets `sync: false`. Preencha:

```
DATABASE_URL               = postgresql://postgres:<SENHA>@db.<REF>.supabase.co:5432/postgres
REDIS_URL                  = rediss://default:<TOKEN>@<HOST>.upstash.io:6379
STORAGE_ENDPOINT           = https://<ACCOUNT_ID>.r2.cloudflarestorage.com
STORAGE_ACCESS_KEY_ID      = <do passo 1>
STORAGE_SECRET_ACCESS_KEY  = <do passo 1>
STORAGE_PUBLIC_URL         = https://pub-<hash>.r2.dev
```

5. Clique **Apply**. Render vai buildar o Docker (~6-10 min primeira vez).
6. Quando status = **Live**: copie a URL publica (ex.
   `https://vibedistro-api.onrender.com`). Salve como `RENDER_API_URL`.
7. Teste healthcheck:

```bash
curl https://<seu-servico>.onrender.com/api/v1/health
# Deve retornar { "status": "ok" } ou similar
```

> Free tier da Render **dorme apos 15 min de inatividade**. Primeira chamada
> apos idle demora ~30-60s pra cold start. E aceitavel pra homolog/demo.

O blueprint cria tambem o **vibedistro-worker** (plano pago), que monta os
pacotes DDEX. Preencha nele `DATABASE_URL`, `REDIS_URL`, `STORAGE_*` e
`DDEX_SENDER_DPID` com os mesmos valores da API. Sem worker os lancamentos
ficam em Enviado e nenhum pacote e montado.

Na API preencha ainda `ISRC_REGISTRANT_PREFIX` (codigo de registrante, ex.
`BRABC`). `DDEX_MESSAGE_CONTROL_TYPE` fica em `TestMessage` ate a loja aprovar
os testes; ai vira `LiveMessage`.

---

## Passo 4 — Vercel (Web Next.js)

Faca login na Vercel CLI e importe o projeto:

```bash
cd /caminho/para/vibedistro

vercel login           # abre browser, autentica com k2publicidade2@gmail.com
vercel link            # "Link to existing project?" -> N; novo projeto
                       # Project name: vibedistro
                       # Root directory: ./ (NAO mudar — o vercel.json ja filtra)

# Adicione as envs de producao
vercel env add NEXT_PUBLIC_API_URL production
# Quando pedir valor: https://<seu-servico>.onrender.com

vercel env add NEXT_PUBLIC_APP_URL production
# Valor: https://vibedistro.vercel.app

vercel env add NEXT_PUBLIC_APP_NAME production
# Valor: VibeDistro

# Deploy producao
vercel --prod
```

Quando terminar, Vercel imprime a URL (`https://vibedistro-xxx.vercel.app`).

### Ajustar CORS na API (se a URL da Vercel for diferente do esperado)

Se o projeto Vercel nao virou `vibedistro.vercel.app`, atualize o env na
Render:

1. Render -> servico `vibedistro-api` -> **Environment** -> editar
   `ALLOWED_ORIGINS` -> adicionar a URL real separada por virgula. Ex:

```
ALLOWED_ORIGINS=https://vibedistro.vercel.app,https://vibedistro-xxx.vercel.app
```

2. **Manual Deploy** -> **Deploy latest commit** (reinicia com a nova env).

---

## Passo 5 — Conferir de ponta a ponta

```bash
curl -sS "https://<seu-servico>.onrender.com/api/v1/health"
```

No navegador:

1. Entre com o admin do seed.
2. **Entregas** -> "Preparacao da distribuidora": tudo deve estar Pronto, menos
   o que depende da loja.
3. **Lancamentos** -> Novo lancamento -> envie capa e masters -> preencha os
   dados -> Mandar para revisao -> Aprovar -> Enviar para as lojas.
4. Em ate um minuto o lancamento mostra "Pacote de teste pronto" e a mensagem
   DDEX para baixar. No R2, o pacote fica em `deliveries/spotify/...`.
5. **Equipe** -> Convidar pessoa -> copie o link e mande para ela.

---

## Troubleshooting rapido

| Sintoma | Causa | Fix |
|---|---|---|
| `P1001` no `prisma db push` | DATABASE_URL errada/porta errada | Session port 5432, senha url-encoded |
| Build Render falha `@vibedistro/*` not found | turbo nao rodou | Dockerfile ja faz `turbo run build --filter=@vibedistro/api`; confirme `dockerContext: .` no render.yaml |
| CORS no browser | ALLOWED_ORIGINS nao inclui URL Vercel | Editar env na Render e redeploy |
| 502/timeout primeira req | Render free dormindo | Esperar 60s, retry |
| Upload 500 | R2 creds erradas | Re-conferir STORAGE_* na Render |
| Login 401 sempre | Seed nao rodou ou senha trocada | Rode o seed de novo com SEED_ADMIN_PASSWORD |

---

## Credenciais

Nenhuma senha, token ou chave entra neste repositorio: ele e publico. As que ja
apareceram em versoes antigas deste arquivo e do `DEPLOY.md` continuam no
historico do git e precisam ser trocadas nos paineis (Supabase, Upstash,
Revelator).

---

## Ambiente de demonstração

Separado da produção, com dados fictícios. Só precisa de uma conta na Render: `render.demo.yaml` cria o site, a API com o worker, o banco e a fila. A Render permite um banco grátis e uma fila grátis por conta.

1. Render → **New → Blueprint** → repositório `k2publicidade/vibedistro`.
2. Escolha a branch que tem o arquivo e, em **Blueprint Path**, digite `render.demo.yaml`.
3. Digite as duas senhas pedidas, com 12 caracteres ou mais: `SEED_ADMIN_PASSWORD` (sua, `admin@vibedistro.com`) e `DEMO_CLIENT_PASSWORD` (do cliente, `cliente@demo.vibedistro.com`).
4. Confira o custo na tela e aplique.
5. **Antes de alguém entrar**, confira se os endereços criados são `vibedistro-demo.onrender.com` (site) e `vibedistro-demo-api.onrender.com` (API). Se a Render criou outros, os nomes já eram de alguém: corrija `NEXT_PUBLIC_API_URL` e `ALLOWED_ORIGINS` e publique o site de novo, senão as senhas iriam para o servidor de outra pessoa.
6. Quando o log da API mostrar `demo: pronto`, abra o site.

- O site grátis dorme após 15 minutos sem uso: abra o link um pouco antes de mostrar.
- O banco grátis expira em 30 dias. Para encerrar, exclua o Blueprint e os serviços dele.
- Os identificadores DDEX e ISRC são fictícios. Nunca use este ambiente para entregar a uma loja.
