import os
import sys
from pathlib import Path

import uvicorn

from workflow.config.env_file import read_env
from workflow.config.load_config import ConfigError, load_config
from workflow.routes.create_app import create_app

HOST = "127.0.0.1"
PORT = 8000
# services/workflow/.env, found from this file and not from the working directory.
ENV_FILE = Path(__file__).resolve().parents[2] / ".env"


def main() -> None:
    try:
        config = load_config(read_env(ENV_FILE, os.environ))
    except ConfigError as error:
        # The message names the variable only, never its value.
        print(f"workflow failed to start: {error}", file=sys.stderr)
        sys.exit(1)
    uvicorn.run(create_app(config), host=HOST, port=PORT)


if __name__ == "__main__":
    main()
