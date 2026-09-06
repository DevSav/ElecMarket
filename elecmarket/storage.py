"""Local persistence shared by plans and the provider cache."""
from contextlib import contextmanager
from pathlib import Path
import os
import sqlite3


@contextmanager
def connection():
    path = Path(os.environ.get("ELECMARKET_DB", "var/plans.sqlite3"))
    path.parent.mkdir(parents=True, exist_ok=True)
    db = sqlite3.connect(path, timeout=10)
    try:
        db.execute("CREATE TABLE IF NOT EXISTS plans (id TEXT PRIMARY KEY, payload TEXT NOT NULL)")
        db.execute("CREATE TABLE IF NOT EXISTS price_cache (day TEXT PRIMARY KEY, payload TEXT NOT NULL, expires REAL NOT NULL)")
        db.execute("CREATE TABLE IF NOT EXISTS provider_gate (provider TEXT PRIMARY KEY, next_request REAL NOT NULL)")
        yield db
        db.commit()
    finally:
        db.close()
