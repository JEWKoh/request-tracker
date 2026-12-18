import secrets

from workflow.config.load_config import Config


def make_config() -> Config:
    """A Config with freshly generated tokens, so no test depends on a fixed secret."""
    return Config(
        web_origin="http://localhost:3000",
        history_url="http://127.0.0.1:3001",
        history_to_workflow_token=secrets.token_hex(32),
        workflow_to_history_token=secrets.token_hex(32),
    )
