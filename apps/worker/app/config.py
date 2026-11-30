from pathlib import Path
from pydantic_settings import BaseSettings, SettingsConfigDict


ROOT_DIR = Path(__file__).resolve().parents[3]
DATA_DIR = Path("/app/data") if Path("/app/data").exists() else ROOT_DIR / "data"


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=str(ROOT_DIR / ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    database_url: str = f"sqlite:///{(Path(__file__).resolve().parents[1] / 'fcpc_dev.db').as_posix()}"
    redis_url: str = "redis://localhost:6379/0"
    jwt_secret: str = "fcpc-dev-secret-change-in-production-32bytes"
    jwt_algorithm: str = "HS256"
    jwt_expire_minutes: int = 43200  # 30 days

    clist_username: str = ""
    clist_api_key: str = ""

    cors_origins: str = "http://localhost:3000,http://127.0.0.1:3000"


settings = Settings()
