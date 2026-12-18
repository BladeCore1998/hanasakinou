FROM node:24.24.0-bookworm-slim AS build
ENV TZ=Asia/Shanghai
WORKDIR /web
ENV NEXT_TELEMETRY_DISABLED=1 CI=true
RUN npm install --global pnpm@11.12.0
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile
COPY . .
RUN pnpm build && pnpm prune --prod --ignore-scripts

FROM node:24.24.0-bookworm-slim
ENV TZ=Asia/Shanghai
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1
WORKDIR /web
COPY --from=build --chown=node:node /web/.next ./.next
COPY --from=build /web/node_modules ./node_modules
COPY --from=build /web/public ./public
COPY --from=build /web/package.json ./
USER node
EXPOSE 3000
CMD ["node","node_modules/next/dist/bin/next","start","--hostname","0.0.0.0"]

