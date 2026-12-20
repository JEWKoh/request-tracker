import argparse
from collections.abc import Sequence
from pathlib import Path
from typing import NoReturn

from workflow.routes.create_app import DEFAULT_DB_PATH


class ArgsError(Exception):
    """A start argument is unknown, has no value or is not valid. The message names the argument."""


class _Parser(argparse.ArgumentParser):
    def error(self, message: str) -> NoReturn:
        raise ArgsError(message)


def parse_args(argv: Sequence[str]) -> Path:
    """Return the database path. The one start argument is --data-dir <absolute directory>.

    It comes from whoever starts the process, never from a request. Without it the default path is used.
    """
    parser = _Parser(prog="workflow", add_help=False, allow_abbrev=False)
    parser.add_argument("--data-dir")
    args = parser.parse_args(argv)
    if args.data_dir is None:
        return DEFAULT_DB_PATH
    data_dir = Path(args.data_dir)
    if not data_dir.is_absolute() or not data_dir.is_dir():
        raise ArgsError("--data-dir must be an absolute path to an existing directory.")
    return data_dir / "runs.sqlite3"
