FROM node:20-alpine
WORKDIR /app
ENV NODE_ENV=production
# Install runtime deps (Zod config validation) from the lockfile.
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY src ./src
# Config is mounted at runtime; example kept for reference.
COPY config ./config
# Durable spool/state live here; mount a persistent volume in production.
RUN mkdir -p /app/data && chown -R node:node /app/data
USER node
CMD ["node", "src/index.js"]
