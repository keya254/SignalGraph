FROM node:20-alpine
WORKDIR /app
ENV NODE_ENV=production
# No external deps; uses Node 20+ built-in fetch/crypto.
COPY package.json ./
COPY src ./src
# Config is mounted at runtime; example kept for reference.
COPY config ./config
USER node
CMD ["node", "src/index.js"]
