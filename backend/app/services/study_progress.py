"""Report milestones of the active job across asyncio.to_thread without leaking to the next job."""

from collections.abc import Callable, Iterator
from contextlib import contextmanager
from contextvars import ContextVar
from enum import IntEnum


class Stage(IntEnum):
    READING = 8
    DRAFTING = 25
    SOLVING = 60
    CHECKING = 75
    RECHECKING = 85
    SAVING = 95


_reporter: ContextVar[Callable[[int], None] | None] = ContextVar("study_reporter", default=None)


@contextmanager
def reporting(callback: Callable[[int], None]) -> Iterator[None]:
    previous = 0

    def update(value: int):
        nonlocal previous
        if value > previous:
            callback(value)
            previous = value

    token = _reporter.set(update)
    try:
        yield
    finally:
        _reporter.reset(token)


def report(stage: Stage) -> None:
    callback = _reporter.get()
    if callback is not None:
        callback(stage.value)
