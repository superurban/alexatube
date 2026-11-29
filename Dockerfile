FROM node:22-bookworm-slim

RUN apt-get update \
 && apt-get install -y --no-install-recommends ffmpeg python3 curl openssl ca-certificates \
 && rm -rf /var/lib/apt/lists/* \
 && curl -fsSL https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp -o /usr/local/bin/yt-dlp \
 && chmod 755 /usr/local/bin/yt-dlp \
 && chown node:node /usr/local/bin/yt-dlp   # damit "yt-dlp -U" sich selbst aktualisieren kann

WORKDIR /app
COPY package*.json ./
RUN npm install --omit=dev
COPY src ./src
COPY scripts ./scripts

RUN mkdir -p /app/cache /app/data && chown -R node:node /app/cache /app/data
USER node
ENV NODE_ENV=production \
    SKILL_OUT=/app/data/skill-package
EXPOSE 3000 3443
CMD ["node", "src/server.js"]
