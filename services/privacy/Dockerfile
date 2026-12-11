FROM python:3.12-slim

# CivicProof privacy service: Presidio + Bangladesh recognizers.
# Pattern-only: no NLP model download. Runs behind an authenticated boundary.
WORKDIR /service
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY app ./app
COPY tests ./tests

# Demo default: token REQUIRED in real deployments; the demo flag only
# relaxes auth on a private local network. Set PRESIDIO_SERVICE_TOKEN.
ENV PYTHONUNBUFFERED=1
EXPOSE 8080
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8080"]
