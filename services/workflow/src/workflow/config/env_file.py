from collections.abc import Mapping
from pathlib import Path


def read_env(path: Path, environ: Mapping[str, str]) -> dict[str, str]:
    """Read KEY=VALUE lines from `path` and return them merged with `environ`, which wins.

    Blank lines, lines starting with # and lines without = are skipped. Values are not unquoted or expanded.
    """
    values: dict[str, str] = {}
    if path.is_file():
        for line in path.read_text(encoding="utf-8").splitlines():
            line = line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            key, _, value = line.partition("=")
            values[key.strip()] = value.strip()
    return {**values, **environ}
