# 居家倉管同步中繼：docker build -t home-relay relay && docker run -d -p 8787:8787 -v home-relay:/data -e RELAY_SECRET=自訂密碼 home-relay
FROM node:22-alpine AS build
WORKDIR /app
COPY package.json tsconfig.json ./
RUN npm install --omit=optional --no-audit --no-fund ws@^8.18.0 typescript@~5.6.3 @types/node@^22 @types/ws@^8
COPY src ./src
RUN npx tsc -p tsconfig.json

FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production DATA_DIR=/data PORT=8787
RUN npm install --no-audit --no-fund ws@^8.18.0
COPY --from=build /app/dist ./dist
VOLUME /data
EXPOSE 8787
CMD ["node", "dist/main.js"]
