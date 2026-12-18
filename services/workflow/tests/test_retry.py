import pytest

from workflow.domain.retry import Fail, Failed, NoRule, NothingToDo, Ok, Retry, RetryLater, Succeed, decide


@pytest.mark.parametrize("outcome", [Ok(), NothingToDo(), NoRule()])
def test_T_3_7_decide_succeeds_for_ok_nothing_to_do_and_no_rule(outcome):
    assert decide(outcome, attempts=1) == Succeed()


def test_T_3_8_decide_retries_after_attempts_1_and_2_with_waits_of_1_and_2_seconds():
    assert decide(RetryLater(), attempts=1) == Retry(wait=1)
    assert decide(RetryLater(), attempts=2) == Retry(wait=2)


@pytest.mark.parametrize("retry_after", [None, 4])
def test_T_3_9_decide_fails_when_a_retry_is_asked_for_after_attempt_3(retry_after):
    assert decide(RetryLater(retry_after, reason="503"), attempts=3) == Fail(reason="503")


def test_T_3_10_decide_waits_for_retry_after_but_never_more_than_30_seconds():
    assert decide(RetryLater(retry_after=7), attempts=1) == Retry(wait=7)
    assert decide(RetryLater(retry_after=120), attempts=1) == Retry(wait=30)


def test_T_3_11_decide_fails_at_once_for_a_failed_outcome():
    assert decide(Failed(reason="404"), attempts=1) == Fail(reason="404")
