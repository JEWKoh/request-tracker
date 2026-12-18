import secrets
import uuid

from workflow.config.load_config import Config


def make_config() -> Config:
    """A Config with freshly generated tokens, so no test depends on a fixed secret."""
    return Config(
        web_origin="http://localhost:3000",
        history_url="http://127.0.0.1:3001",
        history_to_workflow_token=secrets.token_hex(32),
        workflow_to_history_token=secrets.token_hex(32),
    )


def valid_env() -> dict[str, str]:
    """A complete environment for load_config, with freshly generated tokens."""
    return {
        "WEB_ORIGIN": "http://localhost:3000",
        "HISTORY_URL": "http://127.0.0.1:3001",
        "HISTORY_TO_WORKFLOW_TOKEN": secrets.token_hex(32),
        "WORKFLOW_TO_HISTORY_TOKEN": secrets.token_hex(32),
    }


def created_event(**overrides) -> dict:
    """A valid request.created event, as history sends it."""
    event = {
        "id": str(uuid.uuid4()),
        "seq": 1,
        "requestId": str(uuid.uuid4()),
        "type": "request.created",
        "actor": "Alice",
        "at": "2025-01-01T10:00:00.000Z",
        "changes": {"title": "Printer is down", "priority": "high", "status": "open", "assignee": None},
    }
    event.update(overrides)
    return event
