FROM node:26.13.1-bookworm-slim@sha256:5df79989ed685e09f0a98019db4cebfb22fb9df1a53c0161664a011f7ff6b0f1 AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
# D-162: build mode. production = indexable (no noindex header, robots.txt allows crawling); the release build
# (deploy/build-release.sh) passes production for the live site. Anything else builds a noindex staging image.
ARG DEPLOY_MODE=staging
ENV ROCKTAMA_STANDALONE=1 DEPLOY_MODE=$DEPLOY_MODE NEXT_TELEMETRY_DISABLED=1
RUN npm run build

FROM node:26.13.1-bookworm-slim@sha256:5df79989ed685e09f0a98019db4cebfb22fb9df1a53c0161664a011f7ff6b0f1
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 HOSTNAME=0.0.0.0 PORT=3000
COPY --from=build --chown=node:node /app/.next/standalone ./
COPY --from=build --chown=node:node /app/.next/static ./.next/static
COPY --from=build --chown=node:node /app/public ./public
RUN mkdir -p .next/cache .data && chown node:node .next/cache .data
USER node
EXPOSE 3000
CMD ["node", "server.js"]
