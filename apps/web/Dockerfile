# syntax=docker/dockerfile:1
FROM node:24-slim AS build
WORKDIR /app
COPY apps/web/vendor/accord360-ui-0.7.0.tgz vendor/
COPY apps/web/package.json apps/web/package-lock.json apps/web/.npmrc ./
# Authentication exists only in secret/tmpfs mounts during the install; never ARG/ENV/COPY.
RUN --mount=type=secret,id=npm_token \
    --mount=type=secret,id=npmrc \
    --mount=type=tmpfs,target=/run/npm-auth \
    if [ -s /run/secrets/npm_token ]; then \
      printf '//npm.pkg.github.com/:_authToken=%s\n' "$(cat /run/secrets/npm_token)" > /run/npm-auth/npmrc; \
      auth_config=/run/npm-auth/npmrc; \
    elif [ -s /run/secrets/npmrc ]; then auth_config=/run/secrets/npmrc; \
    else echo 'A private package-read npm_token or npmrc BuildKit secret is required.' >&2; exit 1; fi && \
    NPM_CONFIG_USERCONFIG="$auth_config" npm ci --ignore-scripts --no-audit --no-fund
COPY apps/web/ ./
RUN npm run build

FROM node:24-slim
WORKDIR /app
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3000
COPY --from=build /app/dist ./dist
COPY apps/web/server/ ./server/
USER node
EXPOSE 3000
CMD ["node", "server/index.mjs"]
