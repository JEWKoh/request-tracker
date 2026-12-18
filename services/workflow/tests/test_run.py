import dataclasses

import pytest

from workflow.domain.run import InvalidTransition, Run, new_run, transition

STATUSES = ["pending", "running", "succeeded", "failed"]
ALLOWED_MOVES = [("pending", "running"), ("running", "succeeded"), ("running", "failed")]
REFUSED_MOVES = [(a, b) for a in STATUSES for b in STATUSES if (a, b) not in ALLOWED_MOVES]


def a_run(status: str) -> Run:
    return Run(id="run-1", event_id="event-1", request_id="request-1", status=status, attempts=2)


@pytest.mark.parametrize(("start", "to"), ALLOWED_MOVES)
def test_T_3_4_transition_returns_a_new_run_with_the_new_status(start, to):
    before = a_run(start)

    after = transition(before, to)

    assert after == dataclasses.replace(before, status=to)
    assert after is not before
    assert before.status == start


@pytest.mark.parametrize(("start", "to"), REFUSED_MOVES)
def test_T_3_5_transition_refuses_every_other_move(start, to):
    before = a_run(start)

    with pytest.raises(InvalidTransition):
        transition(before, to)

    assert before == a_run(start)


def test_T_3_6_a_new_run_is_pending_with_no_attempts():
    run = new_run(event_id="event-1", request_id="request-1")

    assert run.status == "pending"
    assert run.attempts == 0
    assert run.event_id == "event-1"
    assert run.request_id == "request-1"
    assert run.id
