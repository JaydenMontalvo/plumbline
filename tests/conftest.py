import textwrap

import pytest

from plumbline.store import Store
from plumbline.suite import load_suite

SUITE_YAML = """\
name: sentiment
trials: 4
concurrency: 8
variants:
  - name: v1
    provider: mock
    model: fake-1
    system: Classify sentiment.
    prompt: "Review: {{review}}"
  - name: v2
    provider: mock
    model: fake-1
    system: Classify sentiment carefully.
    prompt: "Review: {{review}}"
defaults:
  graders:
    - type: contains
cases:
  - id: loved-it
    vars: {review: "Loved it"}
    expected: positive
    tags: [easy]
  - id: hated-it
    vars: {review: "Hated it"}
    expected: negative
    tags: [easy]
  - id: mixed
    vars: {review: "Good food, rude staff"}
    expected: negative
    tags: [hard]
"""


@pytest.fixture
def store(tmp_path):
    return Store(tmp_path / ".plumbline")


@pytest.fixture
def write_suite(tmp_path):
    def write(text: str = SUITE_YAML, name: str = "suite.yaml"):
        path = tmp_path / name
        path.write_text(textwrap.dedent(text), encoding="utf-8")
        return path

    return write


@pytest.fixture
def suite(write_suite):
    return load_suite(write_suite())
