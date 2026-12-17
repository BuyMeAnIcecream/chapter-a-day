# Client Dockerfile
FROM node:20-alpine AS base

# Install dependencies
FROM base AS deps
WORKDIR /app
COPY package*.json ./
RUN npm ci

# Build the application
FROM base AS builder
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . ./

# Build arguments
ARG VITE_API_URL=http://localhost:4000
ARG VITE_GA_MEASUREMENT_ID
ENV VITE_API_URL=$VITE_API_URL
ENV VITE_GA_MEASUREMENT_ID=$VITE_GA_MEASUREMENT_ID

RUN npm run generate:favicons && npm run build

# Production image with nginx
FROM nginx:alpine AS runner
WORKDIR /app

# Copy built files
COPY --from=builder /app/dist /usr/share/nginx/html

# nginx proxies chapter page includes and /sitemap.xml to the API server: at
# NGINX_API_URL when nginx reaches it at another address than the browser does
# (docker compose), otherwise at VITE_API_URL
ARG VITE_API_URL=http://localhost:4000
ARG NGINX_API_URL
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY nginx-start.sh /nginx-start.sh
RUN api="${NGINX_API_URL:-$VITE_API_URL}" && api="${api%/}" \
    && sed -i "s|__API_URL__|${api}|" /etc/nginx/conf.d/default.conf \
    && chmod +x /nginx-start.sh

EXPOSE 80

CMD ["/nginx-start.sh"]
