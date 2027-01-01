from pathlib import Path

import pytest

from support import valid_env
from workflow.config.env_file import read_env
from workflow.config.load_config import PLACEHOLDER, Config, ConfigError, load_config

VARIABLES = ["WEB_ORIGIN", "HISTORY_URL", "HISTORY_TO_WORKFLOW_TOKEN", "WORKFLOW_TO_HISTORY_TOKEN"]
TOKENS = ["HISTORY_TO_WORKFLOW_TOKEN", "WORKFLOW_TO_HISTORY_TOKEN"]


@pytest.mark.parametrize("name", VARIABLES)
@pytest.mark.parametrize("blank", [None, "", "   "], ids=["missing", "empty", "blank"])
def test_T_3_39_a_missing_or_blank_variable_is_refused_by_name(name, blank):
    env = valid_env()
    if blank is None:
        del env[name]
    else:
        env[name] = blank

    with pytest.raises(ConfigError) as error:
        load_config(env)

    assert str(error.value) == f"{name} is required."


@pytest.mark.parametrize("url", ["ftp://x", "not a url", "http://", "localhost:3001"])
def test_T_3_40_a_history_url_that_is_not_http_or_https_is_refused_without_its_value(url):
    env = {**valid_env(), "HISTORY_URL": url}

    with pytest.raises(ConfigError) as error:
        load_config(env)

    assert "HISTORY_URL" in str(error.value)
    assert url not in str(error.value)


@pytest.mark.parametrize("name", TOKENS)
def test_T_3_41_a_placeholder_or_short_token_is_refused_without_its_value(name):
    short = "a" * 31

    with pytest.raises(ConfigError) as placeholder:
        load_config({**valid_env(), name: PLACEHOLDER})
    with pytest.raises(ConfigError) as too_short:
        load_config({**valid_env(), name: short})

    assert str(placeholder.value) == f"{name} must not be the placeholder value."
    assert str(too_short.value) == f"{name} must be at least 32 characters."
    assert short not in str(too_short.value)


def test_T_3_41_an_unedited_env_example_is_refused():
    example = Path(__file__).parent.parent / ".env.example"

    with pytest.raises(ConfigError) as error:
        load_config(read_env(example, {}))

    assert str(error.value) == "HISTORY_TO_WORKFLOW_TOKEN must not be the placeholder value."


@pytest.mark.parametrize("name", TOKENS)
def test_T_3_42_a_token_of_exactly_32_characters_is_accepted(name):
    token = "a" * 32 if name == TOKENS[0] else "b" * 32
    env = {**valid_env(), name: token}

    config = load_config(env)

    assert isinstance(config, Config)


@pytest.mark.parametrize("name", TOKENS)
def test_T_6_43_the_token_length_counts_characters_and_not_bytes(name):
    # "é" is two bytes in UTF-8, so 16 of them are 32 bytes but only 16 characters.
    with pytest.raises(ConfigError) as too_short:
        load_config({**valid_env(), name: "é" * 16})
    accepted = load_config({**valid_env(), name: "é" * 32})

    assert str(too_short.value) == f"{name} must be at least 32 characters."
    assert isinstance(accepted, Config)


def test_T_3_42_the_config_has_the_four_values_trimmed():
    env = {**valid_env(), "WEB_ORIGIN": "  http://localhost:3000  "}

    config = load_config(env)

    assert config.web_origin == "http://localhost:3000"
    assert config.history_url == env["HISTORY_URL"]
    assert config.history_to_workflow_token == env["HISTORY_TO_WORKFLOW_TOKEN"]
    assert config.workflow_to_history_token == env["WORKFLOW_TO_HISTORY_TOKEN"]


def test_T_3_43_two_equal_tokens_are_refused_naming_both_and_not_the_value():
    token = "c" * 40
    env = {**valid_env(), "HISTORY_TO_WORKFLOW_TOKEN": token, "WORKFLOW_TO_HISTORY_TOKEN": token}

    with pytest.raises(ConfigError) as error:
        load_config(env)

    assert str(error.value) == "HISTORY_TO_WORKFLOW_TOKEN and WORKFLOW_TO_HISTORY_TOKEN must have different values."
    assert token not in str(error.value)


@pytest.mark.parametrize(
    "origin",
    [
        "*",
        "null",
        "localhost:3000",
        "ftp://localhost:3000",
        "http://",
        "http://localhost:3000/",
        "http://localhost:3000/app",
        "http://localhost:3000?a=1",
        "http://localhost:3000#a",
        "http://user@localhost:3000",
        "http://local host:3000",
        "http://localhost:port",
        "http://localhost:3000,http://example.com",
        "HTTP://localhost:3000",
    ],
)
def test_T_3_130_a_web_origin_that_is_not_an_origin_is_refused_naming_the_variable_only(origin):
    env = {**valid_env(), "WEB_ORIGIN": origin}

    with pytest.raises(ConfigError) as error:
        load_config(env)

    assert str(error.value) == "WEB_ORIGIN must be an http or https origin, such as http://localhost:3000."


@pytest.mark.parametrize(
    "origin",
    ["http://localhost:3000", "https://example.com", "http://127.0.0.1:8080", "https://example.com:443", "http://[::1]:3000"],
)
def test_T_3_131_a_web_origin_with_a_scheme_host_and_optional_port_is_accepted(origin):
    config = load_config({**valid_env(), "WEB_ORIGIN": origin})

    assert config.web_origin == origin
