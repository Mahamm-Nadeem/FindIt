FROM node:22-alpine AS client
WORKDIR /app/client
COPY client/package*.json ./
RUN npm install --no-audit --no-fund
COPY client/ ./
RUN npm run build

FROM node:22-alpine
WORKDIR /app
COPY package*.json ./
RUN npm install --no-audit --no-fund
COPY server/ ./server/
COPY database/ ./database/
COPY --from=client /app/client/dist ./client/dist
ENV PORT=4000
EXPOSE 4000
CMD ["node","server/server.js"]
