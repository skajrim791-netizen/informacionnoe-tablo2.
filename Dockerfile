# syntax=docker/dockerfile:1

FROM node:22-slim AS builder

WORKDIR /app

COPY package.json ./
RUN npm install --no-audit --no-fund

COPY index.html tsconfig.json vite.config.ts server.ts ./
COPY src ./src

RUN npm run build


FROM node:22-slim AS runner

WORKDIR /app

COPY package.json ./
RUN npm install --omit=dev --no-audit --no-fund && npm cache clean --force

COPY --from=builder /app/dist ./dist
COPY tsconfig.json server.ts ./
COPY src/data ./src/data
COPY src/server ./src/server
COPY src/types ./src/types

RUN mkdir -p /app/.data && chown -R node:node /app

ENV NODE_ENV=production
ENV PORT=3000
ENV NPM_CONFIG_UPDATE_NOTIFIER=false
ENV NPM_CONFIG_CACHE=/tmp/.npm

USER node

EXPOSE 3000

CMD ["npm", "start"]
