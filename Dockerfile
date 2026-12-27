FROM node:22-bookworm-slim
ENV NODE_ENV=production PORT=3000
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY . .
RUN mkdir -p /var/lib/albert-ai && chown -R node:node /app /var/lib/albert-ai
USER node
EXPOSE 3000
CMD ["sh","-c","npm run db:migrate && npm start"]
