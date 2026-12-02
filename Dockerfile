# ---- Stage 1: build the React console (Vite) ---------------------------------------------
FROM node:22-alpine AS web
WORKDIR /build/web
COPY web/package.json web/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY web/ ./
# vite.config.ts writes the bundle to ../src/ai_workforce/web
RUN mkdir -p ../src/ai_workforce && npm run build

# ---- Stage 2: Python runtime (no Node.js at runtime) --------------------------------------
FROM python:3.11-slim
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
WORKDIR /app
COPY pyproject.toml README.md ./
COPY src ./src
COPY --from=web /build/src/ai_workforce/web ./src/ai_workforce/web
COPY artifacts/evaluation ./artifacts/evaluation
RUN pip install --no-cache-dir . && mkdir -p /app/data
RUN useradd --create-home --uid 10001 workforce && chown -R workforce /app
USER workforce
EXPOSE 8000
HEALTHCHECK --interval=30s --timeout=3s CMD python -c "import urllib.request;urllib.request.urlopen('http://127.0.0.1:8000/health')"
CMD ["workforce", "serve", "--host", "0.0.0.0", "--port", "8000"]
