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

# Git checkouts made under umask 077 can contain owner-only files. Keep
# source root-owned and grant only read/traverse to the runtime group.
COPY --chown=root:exam app/ ./app/
RUN chmod -R u=rwX,g=rX,o= /app/app
USER exam
RUN test -r app/main.py && test -r app/api.py && test -x app/services \
    && python -c "from pathlib import Path; [compile(p.read_bytes(), str(p), 'exec') for p in Path('app').rglob('*.py')]"
EXPOSE 8002

# The embedded Chroma store must have one writer process. Async job concurrency
# is controlled separately through GENERATION_WORKER_MAX_CONCURRENCY.
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8002", "--workers", "1"]
