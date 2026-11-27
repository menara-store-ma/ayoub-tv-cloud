FROM node:20-alpine
WORKDIR /app
COPY package.json ./
COPY web-app ./web-app
COPY api-tools ./api-tools
COPY data ./data
ENV NODE_ENV=production
EXPOSE 3300
CMD ["node", "web-app/server.mjs"]
