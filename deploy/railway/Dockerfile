# Hosted test deployment (Railway): the Django API, both publication workers and the engine run in
# one container so they share one uploads volume. Built from the repository root.
FROM node:24-slim AS engine
WORKDIR /app
COPY engine/package.json engine/package-lock.json engine/
RUN cd engine && npm ci --omit=dev

FROM python:3.14-slim
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 DJANGO_SETTINGS_MODULE=config.settings.prod
COPY --from=engine /usr/local/bin/node /usr/local/bin/node
WORKDIR /app
COPY requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt gunicorn==23.0.0
COPY manage.py ./
COPY config/ config/
COPY apps/ apps/
COPY db/sql/ db/sql/
COPY reference/tilwa/migrations/ reference/tilwa/migrations/
COPY engine/schemas/ engine/schemas/
# Engine: the reference server modules run in place, as in engine/Dockerfile.
COPY --from=engine /app/engine/node_modules engine/node_modules
COPY engine/package.json engine/
COPY engine/src/ engine/src/
COPY Notch-Demo/shared/ Notch-Demo/shared/
COPY reference/tilwa/package.json reference/tilwa/tsconfig.json reference/tilwa/
COPY reference/tilwa/src/ reference/tilwa/src/
COPY reference/tilwa/pilot/ reference/tilwa/pilot/
COPY deploy/railway/start.sh deploy/railway/start.sh
EXPOSE 8000
CMD ["bash", "deploy/railway/start.sh"]
