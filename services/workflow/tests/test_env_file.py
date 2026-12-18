from workflow.config.env_file import read_env


def test_T_3_44_comments_and_blank_lines_are_skipped_and_the_environment_wins(tmp_path):
    path = tmp_path / ".env"
    path.write_text(
        "# a comment\n"
        "\n"
        "WEB_ORIGIN=http://localhost:3000\n"
        "HISTORY_URL = http://127.0.0.1:3001 \n"
        "TOKEN=\"quoted\"\n"
        "SHARED=from-the-file\n"
        "not a setting\n"
        "   # an indented comment\n"
        "# COMMENTED_OUT=value\n"
        "URL_WITH_EQUALS=http://x/?a=b\n"
    )

    env = read_env(path, {"SHARED": "from-the-environment", "OTHER": "kept"})

    assert env == {
        "WEB_ORIGIN": "http://localhost:3000",
        "HISTORY_URL": "http://127.0.0.1:3001",
        "TOKEN": '"quoted"',
        "SHARED": "from-the-environment",
        "URL_WITH_EQUALS": "http://x/?a=b",
        "OTHER": "kept",
    }


def test_T_3_44_a_missing_file_leaves_the_environment_as_it_is(tmp_path):
    assert read_env(tmp_path / "missing.env", {"A": "1"}) == {"A": "1"}
