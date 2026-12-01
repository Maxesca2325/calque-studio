FROM node:22-bookworm-slim

# Hugging Face Spaces run containers as uid 1000, which is the image's "node" user.
USER node
WORKDIR /home/node/app
ENV NODE_ENV=production HOME=/home/node

COPY --chown=node package.json package-lock.json ./
# Dev dependencies are needed to build the editor and to run the TypeScript server with tsx.
RUN npm ci --include=dev

COPY --chown=node . .
# Hosts that can't store binary files in git (Hugging Face) get the fonts at build time.
RUN ([ -f fonts/anton-400.ttf ] || node scripts/fetch-fonts.mjs) && npx vite build && mkdir -p data

ENV HOST=0.0.0.0 PORT=8787 STUDIO_DATA=/home/node/app/data
EXPOSE 8787
CMD ["npx", "tsx", "server/index.ts"]
