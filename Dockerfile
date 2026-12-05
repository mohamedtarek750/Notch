FROM python:3.14-slim
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
WORKDIR /app
COPY requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt
COPY manage.py pytest.ini ruff.toml ./
COPY config/ config/
COPY apps/ apps/
COPY tests/ tests/
COPY reference/tilwa/migrations/ reference/tilwa/migrations/
# apps/jobs/schema.py validates engine job payloads against these files.
COPY engine/schemas/ engine/schemas/
EXPOSE 8000
CMD ["python", "manage.py", "runserver", "0.0.0.0:8000"]
