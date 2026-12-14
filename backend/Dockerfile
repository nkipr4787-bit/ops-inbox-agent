FROM python:3.13-slim
WORKDIR /app
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
COPY requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt && useradd --system inbox && mkdir /state && chown inbox /state
COPY app/ app/
COPY kb/ kb/
COPY data/ data/
USER inbox
ENV DATABASE_URL=sqlite:////state/inbox.db
EXPOSE 8000
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
