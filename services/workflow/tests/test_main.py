import sys
from types import SimpleNamespace

import pytest

from support import valid_env
from workflow import __main__ as entry

# Uvicorn exits with this code when it cannot start, for example when the port is taken.
UVICORN_STARTUP_FAILURE = 3


@pytest.fixture
def start(monkeypatch, tmp_path):
    """Returns a function that runs main() with a valid environment and a fake uvicorn.run."""
    for name, value in valid_env().items():
        monkeypatch.setenv(name, value)
    monkeypatch.setattr(sys, "argv", ["workflow", "--data-dir", str(tmp_path)])
    monkeypatch.setattr(entry, "create_app", lambda config, *, db_path: object())

    def run(uvicorn_run):
        monkeypatch.setattr(entry, "uvicorn", SimpleNamespace(run=uvicorn_run))
        entry.main()

    return run


def raising(error: BaseException):
    def uvicorn_run(*_args, **_kwargs):
        raise error

    return uvicorn_run


def test_T_4_53_uvicorn_startup_failure_exits_with_code_1_and_logs_nothing_more(start, capsys):
    with pytest.raises(SystemExit) as exit_info:
        start(raising(SystemExit(UVICORN_STARTUP_FAILURE)))

    assert exit_info.value.code == 1
    captured = capsys.readouterr()
    assert captured.out == ""
    assert captured.err == ""


@pytest.mark.parametrize("code", [1, 2, 4])
def test_T_4_54_any_other_exit_code_passes_through_unchanged(start, code):
    with pytest.raises(SystemExit) as exit_info:
        start(raising(SystemExit(code)))

    assert exit_info.value.code == code


def test_T_4_54_an_exception_passes_through_unchanged(start):
    error = RuntimeError("unexpected")

    with pytest.raises(RuntimeError) as raised:
        start(raising(error))

    assert raised.value is error


def test_T_4_55_a_clean_shutdown_returns_without_an_exit_code(start):
    start(lambda *_args, **_kwargs: None)


def test_T_4_55_an_exit_with_code_0_stays_0(start):
    with pytest.raises(SystemExit) as exit_info:
        start(raising(SystemExit(0)))

    assert exit_info.value.code == 0
