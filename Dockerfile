FROM node:22-bookworm-slim AS build
WORKDIR /app
ENV HUSKY=0
COPY package.json package-lock.json ./
RUN npm ci
COPY index.html tsconfig*.json vite.config.ts ./
COPY src/ ./src/
COPY public/ ./public/
ARG VITE_DATA_SOURCE=api
ARG RELEASE_SHA=local
RUN VITE_DATA_SOURCE="$VITE_DATA_SOURCE" npm run build \
    && printf '%s\n' "$RELEASE_SHA" > dist/frontend-version.txt

FROM caddy:2-alpine
ARG RELEASE_SHA=local
LABEL org.opencontainers.image.revision=$RELEASE_SHA
COPY Caddyfile /etc/caddy/Caddyfile
COPY --from=build /app/dist /srv
