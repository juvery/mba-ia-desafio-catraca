FROM node:24-alpine AS base
WORKDIR /app
COPY package.json package-lock.json ./

FROM base AS gates
RUN npm ci --no-audit --no-fund
COPY . .
CMD ["sh", "scripts/gates-in-container.sh"]

FROM base AS deps
RUN npm ci --omit=dev --no-audit --no-fund

FROM node:24-alpine AS runtime
WORKDIR /app
ENV NODE_ENV=production
COPY --from=deps /app/node_modules ./node_modules
COPY package.json ./
COPY migrations ./migrations
COPY src ./src
USER node
CMD ["node", "src/server.ts"]
