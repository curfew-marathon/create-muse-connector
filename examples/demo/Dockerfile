FROM node:26-alpine AS build
WORKDIR /app
COPY package.json package-lock.json tsconfig.base.json ./
COPY packages/cli/package.json packages/cli/
COPY packages/validator/package.json packages/validator/
COPY examples/demo/package.json examples/demo/tsconfig.json examples/demo/
RUN npm ci --workspace @musekit/demo --include-workspace-root
COPY examples/demo/src examples/demo/src
RUN ./node_modules/.bin/tsc -b examples/demo \
    && npm ci --omit=dev --workspace @musekit/demo

FROM node:26-alpine
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build /app/node_modules ./node_modules
COPY examples/demo/package.json examples/demo/
COPY --from=build /app/examples/demo/dist examples/demo/dist
COPY examples/demo/data examples/demo/data
COPY examples/demo/public examples/demo/public
WORKDIR /app/examples/demo
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=3s CMD wget -q -O /dev/null "http://127.0.0.1:${PORT:-3000}/healthz" || exit 1
CMD ["node", "dist/main.js"]
