FROM node:24-bookworm-slim

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci --omit=dev

COPY --chown=node:node src ./src
COPY --chown=node:node frontend ./frontend
COPY --chown=node:node knexfile.cjs ./
COPY --chown=node:node migrations ./migrations
COPY --chown=node:node seeds ./seeds

USER node

EXPOSE 3000

CMD ["sh", "-c", "./node_modules/.bin/knex --knexfile knexfile.cjs --env development migrate:latest && exec node src/start.js"]
