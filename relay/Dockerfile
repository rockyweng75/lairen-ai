# 來人 AI 同步中繼：NAS 建議用 docker-compose.yml（docs/nas-relay.md）；映像 ghcr.io/rockyweng75/lairen-relay
FROM node:22-alpine AS build
WORKDIR /app
# 不複製 package.json：裡面的 @home/shared 是 workspace 套件（只給測試用），npm 上沒有
COPY tsconfig.json ./
# 映像內維持 TypeScript 5.6（純 JS）：TS 7 的編譯器在 optional 的平台套件裡，--omit=optional 會裝不到；tsconfig 兩版通用
RUN npm install --omit=optional --no-audit --no-fund ws@^8.18.0 qrcode@^1.5.4 bonjour-service@^1.4.4 typescript@~5.6.3 @types/node@^22 @types/ws@^8 @types/qrcode@^1.5.5
COPY src ./src
RUN npx tsc -p tsconfig.json

FROM node:22-alpine
LABEL org.opencontainers.image.source="https://github.com/rockyweng75/lairen-ai" \
      org.opencontainers.image.description="來人 AI 家裡自架同步中繼：只存加密資料" \
      org.opencontainers.image.licenses="PolyForm-Noncommercial-1.0.0"
WORKDIR /app
# AUTO_SECRET：沒設 RELAY_SECRET 時自動產生管理密碼存在 /data/relay-secret（配對 QR 不需要知道它）
ENV NODE_ENV=production DATA_DIR=/data PORT=8787 AUTO_SECRET=1
RUN npm install --no-audit --no-fund ws@^8.18.0 qrcode@^1.5.4 bonjour-service@^1.4.4 && npm cache clean --force
COPY --from=build /app/dist ./dist
VOLUME /data
EXPOSE 8787
HEALTHCHECK --interval=60s --timeout=5s --start-period=10s CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||8787)+'/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "dist/main.js"]
