# 多阶段构建：前端构建 + Node(undici 供 Sentinel 桥) + Python 3.12 协议服务端

FROM node:20-bookworm-slim AS webbuild
WORKDIR /web
COPY apps/web/package.json apps/web/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY apps/web/ ./
RUN npm run build

FROM node:20-bookworm-slim AS nodeenv
RUN mkdir -p /opt/nodedeps \
 && cd /opt/nodedeps \
 && npm init -y >/dev/null 2>&1 \
 && npm install --omit=dev --no-audit --no-fund undici@6 >/dev/null 2>&1

FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1

WORKDIR /app

RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates curl libatomic1 \
 && rm -rf /var/lib/apt/lists/*

COPY --from=nodeenv /usr/local/bin/node /usr/local/bin/node
COPY --from=nodeenv /opt/nodedeps/node_modules /app/node_modules
ENV NODE_PATH=/app/node_modules

COPY deploy/server/requirements.txt /app/requirements.txt
RUN pip install --no-cache-dir -r /app/requirements.txt

COPY packages/ /app/packages/
COPY services/ /app/services/
COPY deploy/server/app.py /app/app.py
COPY --from=webbuild /web/dist /app/web

ENV PYTHONPATH=/app/packages/contracts/src:/app/packages/core/src:/app/services/account/src:/app/services/checkout/src:/app/services/payment/src:/app/services/api/src:/app/services/orchestrator/src \
    GSS_WEB_DIR=/app/web \
    GSS_DATA_DIR=/data \
    GSS_CONFIG_DIR=/config \
    GSS_BIND_HOST=0.0.0.0 \
    GSS_BIND_PORT=18120

EXPOSE 18120

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD curl -fsS "http://127.0.0.1:${GSS_BIND_PORT}/api/health" >/dev/null || exit 1

CMD ["sh", "-c", "exec python -m uvicorn app:app --host ${GSS_BIND_HOST} --port ${GSS_BIND_PORT}"]
