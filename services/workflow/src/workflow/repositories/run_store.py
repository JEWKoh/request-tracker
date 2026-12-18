import sqlite3
from pathlib import Path
from typing import Protocol

from workflow.domain.event import CreatedEvent
from workflow.domain.run import Run


class RunStore(Protocol):
    def get(self, run_id: str) -> Run: ...

    def event_for(self, run_id: str) -> CreatedEvent: ...

    def save(self, run: Run) -> None: ...

    def unfinished(self) -> list[Run]: ...

    def list_all(self) -> list[Run]: ...


CREATE_TABLE = """
CREATE TABLE IF NOT EXISTS runs (
  id TEXT PRIMARY KEY,
  event_id TEXT NOT NULL UNIQUE,
  request_id TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('pending', 'running', 'succeeded', 'failed')),
  attempts INTEGER NOT NULL CHECK (attempts BETWEEN 0 AND 3),
  event_json TEXT NOT NULL
)
"""

RUN_COLUMNS = "id, event_id, request_id, status, attempts"


class SqliteRunStore:
    """Stores runs in SQLite. Every query uses `?` parameters, and values are never put into SQL text."""

    def __init__(self, path: Path) -> None:
        # Autocommit, so each change is on disk before the runner continues. The connection is shared
        # between threads only because it is used one call at a time, from the event loop.
        self._db = sqlite3.connect(path, isolation_level=None, check_same_thread=False)
        self._db.execute(CREATE_TABLE)

    def insert_if_new(self, run: Run, event_json: str) -> bool:
        """Store the run unless its event id already has one. Returns whether a run was stored."""
        cursor = self._db.execute(
            "INSERT INTO runs (id, event_id, request_id, status, attempts, event_json) "
            "VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(event_id) DO NOTHING",
            (run.id, run.event_id, run.request_id, run.status, run.attempts, event_json),
        )
        return cursor.rowcount == 1

    def get(self, run_id: str) -> Run:
        row = self._db.execute(f"SELECT {RUN_COLUMNS} FROM runs WHERE id = ?", (run_id,)).fetchone()
        return Run(*row)

    def event_for(self, run_id: str) -> CreatedEvent:
        # event_json holds the event that POST /events validated, so it is read back as the same model.
        (event_json,) = self._db.execute("SELECT event_json FROM runs WHERE id = ?", (run_id,)).fetchone()
        return CreatedEvent.model_validate_json(event_json)

    def save(self, run: Run) -> None:
        self._db.execute(
            "UPDATE runs SET status = ?, attempts = ? WHERE id = ?",
            (run.status, run.attempts, run.id),
        )

    def list_all(self) -> list[Run]:
        rows = self._db.execute(f"SELECT {RUN_COLUMNS} FROM runs ORDER BY rowid").fetchall()
        return [Run(*row) for row in rows]

    def unfinished(self) -> list[Run]:
        rows = self._db.execute(
            f"SELECT {RUN_COLUMNS} FROM runs WHERE status IN ('pending', 'running') ORDER BY rowid"
        ).fetchall()
        return [Run(*row) for row in rows]

    def close(self) -> None:
        self._db.close()
