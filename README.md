# VibeDistro

Distribuidora de música própria: o selo sobe masters e capas, revisa, aprova e o sistema monta o pacote DDEX que cada loja recebe, sem agregador no meio.

## Stack

| Camada | Tecnologia |
|--------|-----------|
| Monorepo | Turborepo |
| API | NestJS 10, Prisma, PostgreSQL |
| Web | Next.js 15, shadcn/ui, TanStack Query |
| Worker | BullMQ, Redis |
| Auth | JWT + Refresh Token rotation |
| Entrega | DDEX ERN 4.3 direto para a loja (Spotify primeiro) |
| Arquivos | Cloudflare R2 / S3 (disco local só em desenvolvimento) |
| Infra local | Docker Compose |

## Estrutura

```
vibedistro/
├── apps/
│   ├── api/          # NestJS REST API (porta 3001)
│   ├── web/          # Next.js 15 frontend (porta 3000)
│   └── worker/       # BullMQ job processor
├── packages/
│   ├── database/     # Prisma schema + cliente singleton
│   ├── config/       # Zod env schemas por app
│   ├── types/        # TypeScript interfaces compartilhadas
│   └── integrations/ # DDEX ERN 4.3, storage; Revelator (legado, desligado)
├── docker-compose.yml
└── .env.example
```

## Setup rápido

### Pré-requisitos

- Node.js 20+
- npm 10+
- Docker + Docker Compose

### 1. Clonar e instalar

```bash
git clone <repo>
cd vibedistro
npm install
```

### 2. Configurar variáveis de ambiente

```bash
cp .env.example .env
# Editar .env com suas credenciais
```

### 3. Subir infraestrutura (Postgres + Redis)

```bash
docker compose up postgres redis -d
```

### 4. Banco de dados

```bash
npm run db:generate   # Gerar cliente Prisma
npm run db:push       # Aplicar schema ao banco
npm run db:seed       # Seed: permissões + roles do sistema
```

### 5. Desenvolvimento

```bash
npm run dev           # Inicia api + web + worker em paralelo
```

Acesse:
- Web: http://localhost:3000
- API: http://localhost:3001/api/v1
- Swagger: http://localhost:3001/api/v1/docs (apenas em development)

## Scripts disponíveis

```bash
# Monorepo (raiz)
npm run dev             # Todos os apps em modo watch
npm run build           # Build de todos os packages + apps
npm run lint            # ESLint em todo o monorepo
npm run typecheck       # tsc --noEmit em todo o monorepo
npm run test            # Testes em todo o monorepo

# Banco de dados
npm run db:generate     # prisma generate
npm run db:push         # prisma db push (dev — sem migration file)
npm run db:migrate      # prisma migrate dev (gera migration file)
npm run db:studio       # Prisma Studio na porta 5555
npm run db:seed         # ts-node seed.ts

# Por app
npm run dev --workspace=apps/api
npm run dev --workspace=apps/web
npm run dev --workspace=apps/worker
```

## Como uma música chega à loja

1. **Rascunho**: título, artista, capa (JPEG/PNG quadrado, 3000 a 10000 px, RGB) e masters (WAV/FLAC estéreo, 16 ou 24 bits, a partir de 44,1 kHz). O ISRC sai sozinho quando `ISRC_REGISTRANT_PREFIX` está configurado; o UPC/EAN é digitado.
2. **Em revisão → Aprovado**: quem tem a permissão de aprovar confere ou pede ajustes com um recado.
3. **Enviado**: a API põe o lançamento na fila `sync-release`; o worker confere tudo de novo, monta o XML ERN 4.3 com os hashes dos arquivos e guarda o pacote no storage, em `deliveries/<loja>/<data>/<UPC>`. Se falhar 5 vezes, o lançamento volta para Aprovado e o autor recebe um aviso.
4. **Entregue → No ar**: marcados na tela, porque o envio automático (SFTP) depende do acesso que a loja libera no credenciamento.

A tela **Entregas** mostra os pacotes prontos, a mensagem DDEX de cada um e o que falta configurar.

O que a VibeDistro precisa ter antes de enviar de verdade: DPID e licença DDEX (`DDEX_SENDER_DPID`), código de registrante ISRC, storage R2/S3 e o credenciamento de cada loja. Enquanto `DDEX_MESSAGE_CONTROL_TYPE=TestMessage`, os pacotes saem marcados como teste.

O código da Revelator continua em `packages/integrations/src/revelator`, desligado (`REVELATOR_ENABLED=false`).

## RBAC

Permissões armazenadas no JWT como array `permissions[]`:

```
Format: resource:action[:scope]

Exemplos:
  release:create
  release:submit:tenant
  user:invite:tenant
  analytics:read
  royalty:read:own
```

Roles de sistema (seeded):
- `super_admin` — acesso irrestrito
- `label_owner` — gestão completa do tenant
- `catalog_manager` — prepara lançamentos e faixas; não aprova nem envia
- `artist` — reservado, ainda sem permissões (não aparece nos convites)

## Multi-tenancy

Isolamento por `tenantId` em todas as queries. Fluxo:

1. JWT payload contém `tenantId` e `permissions[]`
2. `TenantGuard` valida que `:tenantId` na URL bate com o JWT
3. Todos os services recebem `tenantId` do request context
4. Todas as queries incluem `where: { tenantId }`

## Filas BullMQ

| Fila | Propósito | Concorrência |
|------|-----------|-------------|
| `sync-release` | Montar e guardar os pacotes DDEX | 5 |
| `webhook-process` | Eventos de webhook (Revelator, legado) | 10 |
| `analytics-ingest` | Streams e extratos da Revelator (legado) | 3 |

## Deploy com Docker Compose (completo)

```bash
# Subir tudo
docker compose up -d

# Ver logs
docker compose logs -f api worker

# Parar
docker compose down

# Resetar volumes (apaga dados)
docker compose down -v
```

## Variáveis de ambiente obrigatórias

| Variável | Onde | Descrição |
|----------|------|-----------|
| `DATABASE_URL` | api, worker | Connection string PostgreSQL |
| `REDIS_URL` | api, worker | Connection string Redis |
| `JWT_SECRET` | api | Segredo para assinar access tokens |
| `JWT_REFRESH_SECRET` | api | Segredo para refresh tokens |

Ver `.env.example` para a lista completa com documentação.

## O que ainda falta

- Envio automático por SFTP, assim que uma loja liberar o acesso
- Leitura dos relatórios de streams e vendas das lojas (as telas já existem)
- Divisão de royalties entre participantes e pagamentos
- Envio de convites e avisos por e-mail (hoje o link do convite é copiado na tela)
