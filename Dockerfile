FROM node:24-bookworm-slim AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY index.html app.js style.css ./
COPY public ./public
RUN npm run build
FROM node:24-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production
COPY package*.json ./
RUN npm ci --omit=dev && mkdir -p /app/data && chown node:node /app/data && chmod 700 /app/data
COPY --from=build /app/dist ./dist
COPY server.mjs backup.mjs restore.mjs ./
USER node
CMD ["node","server.mjs"]
