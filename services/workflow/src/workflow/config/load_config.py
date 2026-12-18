import re
from collections.abc import Mapping
from dataclasses import dataclass, field
from urllib.parse import urlparse

PLACEHOLDER = "replace-with-a-long-random-value"
MIN_TOKEN_LENGTH = 32


class ConfigError(Exception):
    """A setting is missing or invalid. The message names the variable and never includes a value."""


@dataclass(frozen=True)
class Config:
    web_origin: str
    history_url: str
    # Tokens are left out of repr so a logged Config never shows them.
    history_to_workflow_token: str = field(repr=False)
    workflow_to_history_token: str = field(repr=False)


def _required(env: Mapping[str, str], name: str) -> str:
    value = env.get(name, "").strip()
    if not value:
        raise ConfigError(f"{name} is required.")
    return value


def _http_url(env: Mapping[str, str], name: str) -> str:
    value = _required(env, name)
    try:
        parsed = urlparse(value)
    except ValueError:
        raise ConfigError(f"{name} must be an http or https URL.") from None
    if parsed.scheme not in ("http", "https") or not parsed.hostname:
        raise ConfigError(f"{name} must be an http or https URL.")
    return value


# scheme, host and optional port. No path, no trailing slash, no wildcard.
ORIGIN = re.compile(r"https?://(?:[A-Za-z0-9.-]+|\[[0-9A-Fa-f:.]+\])(?::[0-9]{1,5})?")


def _origin(env: Mapping[str, str], name: str) -> str:
    value = _required(env, name)
    if not ORIGIN.fullmatch(value):
        raise ConfigError(f"{name} must be an http or https origin, such as http://localhost:3000.")
    return value


def _token(env: Mapping[str, str], name: str) -> str:
    value = _required(env, name)
    if value == PLACEHOLDER:
        raise ConfigError(f"{name} must not be the placeholder value.")
    if len(value) < MIN_TOKEN_LENGTH:
        raise ConfigError(f"{name} must be at least {MIN_TOKEN_LENGTH} characters.")
    return value


def load_config(env: Mapping[str, str]) -> Config:
    """The service refuses to start unless all four settings are present and valid."""
    web_origin = _origin(env, "WEB_ORIGIN")
    history_url = _http_url(env, "HISTORY_URL")
    history_to_workflow = _token(env, "HISTORY_TO_WORKFLOW_TOKEN")
    workflow_to_history = _token(env, "WORKFLOW_TO_HISTORY_TOKEN")
    if history_to_workflow == workflow_to_history:
        raise ConfigError("HISTORY_TO_WORKFLOW_TOKEN and WORKFLOW_TO_HISTORY_TOKEN must have different values.")
    return Config(
        web_origin=web_origin,
        history_url=history_url,
        history_to_workflow_token=history_to_workflow,
        workflow_to_history_token=workflow_to_history,
    )
