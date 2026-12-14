FROM node:alpine

RUN apk add --no-cache openssl make

WORKDIR /app

COPY package*.json ./
COPY prisma ./prisma/
COPY prisma.config.ts ./

RUN npm ci

COPY . .

RUN npm run build

CMD ["sh", "-c", "npx prisma migrate deploy && node dist/main"]
