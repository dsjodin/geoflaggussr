# --- Bygg klienten ---
FROM node:24-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build && npm prune --omit=dev

# --- Körmiljö ---
FROM node:24-alpine
WORKDIR /app
ENV NODE_ENV=production \
    PORT=7010 \
    DB_PATH=/data/scores.db
COPY --from=build /app/package.json ./
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY server ./server
RUN mkdir -p /data && chown node:node /data
USER node
VOLUME /data
EXPOSE 7010
HEALTHCHECK --interval=30s --timeout=3s CMD wget -qO- http://localhost:7010/api/leaderboard?limit=1 >/dev/null || exit 1
CMD ["node", "--disable-warning=ExperimentalWarning", "server/index.js"]
