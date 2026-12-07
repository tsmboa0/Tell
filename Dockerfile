# One image for every Tell app service. Each Railway service sets START_CMD (see docs/deploy.md).
FROM node:22-slim
RUN corepack enable && corepack prepare pnpm@10.12.4 --activate
WORKDIR /app
COPY . .
RUN pnpm install --frozen-lockfile
ENV NODE_ENV=production
CMD ["sh", "-c", "pnpm exec tsx packages/db/migrate.ts && exec sh -c \"$START_CMD\""]
