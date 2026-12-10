# Buzi AI Experience — content factory. Needs FFmpeg (rendering), espeak-ng (placeholder voice),
# Chromium (brand layer rendering) and the Inter font family.
FROM node:22-bookworm-slim
RUN apt-get update \
 && apt-get install -y --no-install-recommends ffmpeg espeak-ng chromium fonts-inter fonts-dejavu-core ca-certificates \
 && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev
COPY . .
RUN useradd --create-home --uid 10001 factory && mkdir -p /data && chown factory /data
USER factory
ENV APP_ENV=production NODE_ENV=production PORT=4100 DATA_DIR=/data CHROMIUM_PATH=/usr/bin/chromium
VOLUME ["/data"]
EXPOSE 4100
HEALTHCHECK CMD node -e "fetch('http://localhost:'+(process.env.PORT||4100)+'/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "--no-warnings=ExperimentalWarning", "src/server.js"]
