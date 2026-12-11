FROM node:24-bookworm-slim
ENV NEXT_TELEMETRY_DISABLED=1
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates git openssl \
    && rm -rf /var/lib/apt/lists/* \
    && npm install --global pnpm@9.15.0
WORKDIR /app
RUN chown node:node /app
COPY --chown=node:node . .
USER node
RUN pnpm install --frozen-lockfile
RUN AUTH_URL=https://latchops.dev RAYON_NUM_THREADS=2 NODE_OPTIONS=--max-old-space-size=2048 pnpm build
RUN mkdir -p /app/apps/web/.review-data
WORKDIR /app/apps/web
ENV NODE_ENV=production
CMD ["node", "node_modules/next/dist/bin/next", "start", "-H", "0.0.0.0"]
