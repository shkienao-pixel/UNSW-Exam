FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    ANONYMIZED_TELEMETRY=False \
    DATA_DIR=/data
WORKDIR /app

COPY requirements.txt .
RUN python -m pip install --no-cache-dir -r requirements.txt \
    && python -m pip check \
    && groupadd --system exam \
    && useradd --system --gid exam --create-home exam \
    && install -d -o exam -g exam /data

COPY app/ ./app/
USER exam
EXPOSE 8002

# The embedded Chroma store must have one writer process. Async job concurrency
# is controlled separately through GENERATION_WORKER_MAX_CONCURRENCY.
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8002", "--workers", "1"]
