import os
import sys
from pathlib import Path

import uvicorn

from workflow.config.args import ArgsError, parse_args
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
        db_path = parse_args(sys.argv[1:])
    except (ConfigError, ArgsError) as error:
        # The message names the variable or the argument only, never a value.
        print(f"workflow failed to start: {error}", file=sys.stderr)
        sys.exit(1)
    uvicorn.run(create_app(config, db_path=db_path), host=HOST, port=PORT)


if __name__ == "__main__":
    main()
