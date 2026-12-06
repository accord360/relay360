FROM node:24-slim AS build
WORKDIR /app
COPY apps/web/package.json apps/web/package-lock.json ./
# The checked-in package artifact makes clean/Docker installation independent of sibling paths.
COPY apps/web/vendor/ ./vendor/
RUN npm ci --no-audit --no-fund
COPY apps/web/ ./
RUN npm run build

FROM node:24-slim
WORKDIR /app
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3000
COPY --from=build /app/dist ./dist
COPY apps/web/server/index.mjs apps/web/server/proxy.mjs ./server/
USER node
EXPOSE 3000
CMD ["node", "server/index.mjs"]
