import dataclasses
import json

from support import created_event
from workflow.domain.event import CreatedEvent
from workflow.domain.run import new_run
from workflow.repositories.run_store import SqliteRunStore

INJECTION = "'); DROP TABLE runs; --"


EVENT = created_event()


def event_json(title: str = "Printer is down") -> str:
    return json.dumps({**EVENT, "changes": {**EVENT["changes"], "title": title}})


def as_event(text: str) -> CreatedEvent:
    return CreatedEvent.model_validate_json(text)


def test_T_3_17_a_run_and_its_event_are_read_back_unchanged_after_reopening_the_file(tmp_path):
    path = tmp_path / "runs.sqlite3"
    run = new_run(event_id="event-1", request_id="request-1")
    store = SqliteRunStore(path)
    store.insert_if_new(run, event_json())
    saved = dataclasses.replace(run, status="running", attempts=2)
    store.save(saved)
    store.close()

    reopened = SqliteRunStore(path)

    assert reopened.get(run.id) == saved
    assert reopened.event_for(run.id) == as_event(event_json())
    reopened.close()


def test_T_3_18_the_same_event_id_twice_stores_one_run(tmp_path):
    store = SqliteRunStore(tmp_path / "runs.sqlite3")
    first = new_run(event_id="event-1", request_id="request-1")
    second = new_run(event_id="event-1", request_id="request-1")

    assert store.insert_if_new(first, event_json("First")) is True
    assert store.insert_if_new(second, event_json("Second")) is False

    assert store.list_all() == [first]
    assert store.event_for(first.id) == as_event(event_json("First"))
    store.close()


def test_T_3_19_text_that_looks_like_sql_is_stored_and_read_back_as_text(tmp_path):
    store = SqliteRunStore(tmp_path / "runs.sqlite3")
    run = new_run(event_id="event-1", request_id=INJECTION)

    store.insert_if_new(run, event_json(INJECTION))

    assert store.get(run.id).request_id == INJECTION
    assert store.event_for(run.id) == as_event(event_json(INJECTION))
    assert store.list_all() == [run]
    store.close()


def test_T_3_20_unfinished_returns_pending_and_running_runs_and_list_all_keeps_creation_order(tmp_path):
    store = SqliteRunStore(tmp_path / "runs.sqlite3")
    runs = [
        dataclasses.replace(new_run(f"event-{status}", "request-1"), status=status)
        for status in ["succeeded", "pending", "failed", "running"]
    ]
    for run in runs:
        store.insert_if_new(run, event_json())

    assert store.list_all() == runs
    assert store.unfinished() == [runs[1], runs[3]]
    store.close()
