import workflow


def test_T_3_1_the_test_setup_runs_and_finds_the_workflow_package():
    assert workflow.__name__ == "workflow"
