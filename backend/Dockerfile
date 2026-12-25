FROM node:24-bookworm-slim AS runtime
RUN apt-get update && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends \
    ca-certificates ffmpeg libreoffice-writer libreoffice-calc libreoffice-impress \
    poppler-utils imagemagick chromium fonts-liberation2 fonts-crosextra-carlito \
    fonts-crosextra-caladea fonts-noto-core fonts-noto-cjk tini util-linux \
    && rm -rf /var/lib/apt/lists/*

FROM node:24-bookworm-slim AS build
WORKDIR /app
COPY backend/package*.json ./backend/
COPY frontend/package*.json ./frontend/
RUN npm ci --prefix backend && npm ci --prefix frontend
COPY backend ./backend
COPY frontend ./frontend
RUN npm run build --prefix backend && npm run build --prefix frontend \
    && npm prune --prefix backend --omit=dev \
    && mkdir -p /release/backend /release/frontend \
    && mv backend/dist backend/node_modules backend/package.json /release/backend/ \
    && mv frontend/dist /release/frontend/

FROM runtime
WORKDIR /app/backend
ENV NODE_ENV=production PORT=8080 HOME=/tmp CHROMIUM_PATH=/usr/bin/chromium
COPY --from=build --chown=node:node /release/ /app/
USER node
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s CMD node -e "fetch('http://127.0.0.1:'+process.env.PORT+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
ENTRYPOINT ["/usr/bin/tini","--"]
CMD ["node","dist/server.js"]
