FROM python:3.12-slim
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY rodi rodi
COPY business business
COPY persistence persistence
COPY presentation/api presentation/api
COPY presentation/__init__.py presentation/__init__.py
COPY scripts scripts
EXPOSE 8000
CMD ["uvicorn", "presentation.api.main:app", "--host", "0.0.0.0", "--port", "8000"]
