import json
import time
from threading import Lock
from typing import Any

from app.config import settings

try:
    import redis  # type: ignore
except ImportError:
    redis = None


class CacheClient:
    """TTL cache backed by Redis when reachable, with thread-safe in-memory fallback."""

    def __init__(self) -> None:
        self._memory: dict[str, tuple[float, str]] = {}
        self._lock = Lock()
        self._redis = None
        if redis is not None and settings.redis_url:
            try:
                client = redis.from_url(settings.redis_url, decode_responses=True, socket_connect_timeout=1)
                client.ping()
                self._redis = client
            except Exception:
                self._redis = None

    def get_json(self, key: str) -> Any | None:
        if self._redis is not None:
            try:
                raw = self._redis.get(key)
                return json.loads(raw) if raw else None
            except Exception:
                pass
        with self._lock:
            item = self._memory.get(key)
            if not item:
                return None
            expires_at, raw = item
            if time.time() > expires_at:
                self._memory.pop(key, None)
                return None
            return json.loads(raw)

    def set_json(self, key: str, value: Any, ttl_seconds: int = 300) -> None:
        raw = json.dumps(value, default=str)
        if self._redis is not None:
            try:
                self._redis.setex(key, ttl_seconds, raw)
                return
            except Exception:
                pass
        with self._lock:
            self._memory[key] = (time.time() + ttl_seconds, raw)

    def delete(self, key: str) -> None:
        if self._redis is not None:
            try:
                self._redis.delete(key)
            except Exception:
                pass
        with self._lock:
            self._memory.pop(key, None)


cache = CacheClient()
