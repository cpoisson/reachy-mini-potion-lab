"""Regression coverage for deleting custom personalities."""

from pathlib import Path
from unittest.mock import MagicMock

import pytest

from reachy_mini_potion_lab.config import config
from reachy_mini_potion_lab.personality import delete_personality
from reachy_mini_potion_lab.personality_routes import (
    RouteError,
    PersonalityOps,
    build_personality_ops,
)


def _ops(persisted: str | None = None) -> PersonalityOps:
    return build_personality_ops(
        MagicMock(),
        lambda: None,
        get_persisted_personality=lambda: persisted,
    )


def test_delete_refuses_path_outside_user_root(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    """Profile deletion cannot escape the user profile root."""
    monkeypatch.setattr(config, "INSTANCE_PATH", tmp_path)
    victim = tmp_path / "user_personalities" / "outside_target"
    victim.mkdir(parents=True)

    assert delete_personality("user_personalities/../outside_target") is False
    assert victim.is_dir()


def test_locked_mode_rejects_profile_creation_and_deletion(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Locked mode prevents profile creation and deletion."""
    monkeypatch.setattr(config, "INSTANCE_PATH", tmp_path)
    monkeypatch.setattr("reachy_mini_potion_lab.personality_routes.LOCKED_PROFILE", "default")
    ops = _ops()

    with pytest.raises(RouteError) as save_error:
        ops.save({"name": "new_profile", "instructions": "Hello."})
    with pytest.raises(RouteError) as delete_error:
        ops.delete("user_personalities/old")

    assert save_error.value.reason == "profile_locked"
    assert delete_error.value.reason == "profile_locked"
    assert not (tmp_path / "user_personalities" / "new_profile").exists()
