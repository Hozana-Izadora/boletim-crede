# Boletim de Tráfego - servidor Node (API + arquivos do app)
FROM node:22-alpine

ENV NODE_ENV=production \
    PORT=3000 \
    PUBLIC_DIR=/app/public

WORKDIR /app/server
COPY server/package.json server/package-lock.json* ./
RUN npm install --omit=dev --no-audit --no-fund && npm cache clean --force

COPY server/ ./
COPY public/ /app/public/

USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
  CMD wget -qO- http://127.0.0.1:3000/api/saude || exit 1

CMD ["node", "src/index.js"]
