import pytest

from workflow.config.args import ArgsError, parse_args
from workflow.routes.create_app import DEFAULT_DB_PATH


def test_T_4_4_no_arguments_use_the_default_database_path():
    assert parse_args([]) == DEFAULT_DB_PATH


def test_T_4_4_an_absolute_existing_data_dir_puts_the_database_inside_it(tmp_path):
    assert parse_args(["--data-dir", str(tmp_path)]) == tmp_path / "runs.sqlite3"


def test_T_4_5_a_relative_path_is_refused_by_name():
    with pytest.raises(ArgsError, match="--data-dir"):
        parse_args(["--data-dir", "data"])


def test_T_4_5_a_missing_directory_is_refused_by_name(tmp_path):
    with pytest.raises(ArgsError, match="--data-dir"):
        parse_args(["--data-dir", str(tmp_path / "missing")])


def test_T_4_5_a_path_that_is_a_file_is_refused_by_name(tmp_path):
    file = tmp_path / "file.txt"
    file.write_text("x")

    with pytest.raises(ArgsError, match="--data-dir"):
        parse_args(["--data-dir", str(file)])


def test_T_4_5_a_missing_value_is_refused_by_name():
    with pytest.raises(ArgsError, match="--data-dir"):
        parse_args(["--data-dir"])


def test_T_4_5_an_unknown_argument_is_refused_by_name():
    with pytest.raises(ArgsError, match="--nope"):
        parse_args(["--nope"])
