# Build from the REPOSITORY ROOT so the extension's docx exporter is included:
#   docker build -f cloud/Dockerfile -t coverage-cloud .
FROM node:20-slim
WORKDIR /app
COPY cloud/package*.json ./cloud/
RUN cd cloud && npm ci --omit=dev
COPY cloud ./cloud
COPY docx-export.js ./
COPY lib/docx.umd.js ./lib/
EXPOSE 8080
CMD ["node", "cloud/server.js"]
