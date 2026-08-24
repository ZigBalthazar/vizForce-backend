# ---- build ----
FROM node:20-alpine AS build
WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

COPY tsconfig.json tsconfig.build.json nest-cli.json ./
COPY src ./src
RUN npm run build

# ---- runtime ----
FROM node:20-alpine
WORKDIR /app
ENV NODE_ENV=production

# No migration CLI at runtime anymore (schema comes from TypeORM `synchronize`
# on boot — see DatabaseModule), so the runtime image only needs prod deps,
# not the full TS toolchain.
COPY package.json package-lock.json ./
RUN npm ci --omit=dev

# dist/ already contains views/public (copied in during `nest build` via
# nest-cli.json's "assets" config), so this one copy carries everything.
COPY --from=build /app/dist ./dist

EXPOSE 4000
CMD ["node", "dist/main.js"]
