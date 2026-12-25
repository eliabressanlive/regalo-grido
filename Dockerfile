# Il server per Fly.io. dist/ si costruisce prima, sul PC: usa `npm run pubblica`, che fa tutte e due le cose.
FROM node:26-slim
ENV NODE_ENV=production
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts
COPY . .
USER node
EXPOSE 8080/tcp 8081/udp
CMD ["node", "packages/server/main.ts"]
