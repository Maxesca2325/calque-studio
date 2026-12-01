FROM node:22-bookworm-slim

WORKDIR /app
ENV NODE_ENV=production

COPY package.json package-lock.json ./
# Dev dependencies are needed to build the editor and to run the TypeScript server with tsx.
RUN npm ci --include=dev

COPY . .
RUN npx vite build

ENV HOST=0.0.0.0 STUDIO_DATA=/app/data
EXPOSE 8787
CMD ["npx", "tsx", "server/index.ts"]
