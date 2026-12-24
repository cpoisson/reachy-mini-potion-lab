import sys
import importlib
import threading
from types import ModuleType
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor

import pytest

import reachy_mini_potion_lab.config as config_mod
from reachy_mini_potion_lab.profile_store import write_profile


def _reload_core_tools() -> ModuleType:
    """Reload core_tools after config object has been patched."""
    for module_name in list(sys.modules):
        if module_name.startswith(("reachy_mini_potion_lab.tools.", "reachy_mini_potion_lab._external_tools.")):
            sys.modules.pop(module_name, None)

    sys.modules.pop("reachy_mini_potion_lab.tools.core_tools", None)
    core_tools_mod = importlib.import_module("reachy_mini_potion_lab.tools.core_tools")
    core_tools_mod.initialize_tools()
    return core_tools_mod


def test_external_profile_can_use_builtin_tools(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    """External profile defaults can reference shared application tools."""
    profile_name = "ext_profile_test"
    external_profiles_root = tmp_path / "external_profiles"
    profile_dir = external_profiles_root / profile_name
    write_profile(profile_name, profile_dir, "hello", ["dance"])

    monkeypatch.setattr(config_mod.config, "REACHY_MINI_CUSTOM_PROFILE", profile_name)
    monkeypatch.setattr(config_mod.config, "PROFILES_DIRECTORY", external_profiles_root)
    monkeypatch.setattr(config_mod.config, "TOOLS_DIRECTORY", None)
    monkeypatch.setattr(config_mod.config, "AUTOLOAD_EXTERNAL_TOOLS", False)

    core_tools_mod = _reload_core_tools()

    assert "dance" in core_tools_mod.ALL_TOOLS
    assert "dance" not in sys.modules


def test_missing_profile_raises_runtime_error_instead_of_exiting(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Library callers should receive a catchable initialization failure."""
    external_profiles_root = tmp_path / "external_profiles"
    external_profiles_root.mkdir()

    monkeypatch.setattr(config_mod.config, "REACHY_MINI_CUSTOM_PROFILE", "missing")
    monkeypatch.setattr(config_mod.config, "PROFILES_DIRECTORY", external_profiles_root)
    monkeypatch.setattr(config_mod.config, "TOOLS_DIRECTORY", None)
    monkeypatch.setattr(config_mod.config, "AUTOLOAD_EXTERNAL_TOOLS", False)

    with pytest.raises(RuntimeError, match="Failed to read tools for profile 'missing'"):
        _reload_core_tools()


def test_external_tools_fail_on_duplicate_tool_names(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    """Loading must fail if multiple tools declare the same Tool.name."""
    external_tools_root = tmp_path / "external_tools"
    external_tools_root.mkdir(parents=True)

    duplicate_tool_source = "\n".join(
        [
            "from typing import Any, Dict",
            "from reachy_mini_potion_lab.tools.core_tools import Tool, ToolDependencies",
            "",
            "class DupTool(Tool):",
            '    name = "dup_tool"',
            '    description = "Duplicate tool name"',
            '    parameters_schema = {"type": "object", "properties": {}, "required": []}',
            "",
            "    async def __call__(self, deps: ToolDependencies, **kwargs: Any) -> Dict[str, Any]:",
            '        return {"status": "ok"}',
            "",
        ]
    )
    (external_tools_root / "ext_dup_a.py").write_text(duplicate_tool_source, encoding="utf-8")
    (external_tools_root / "ext_dup_b.py").write_text(duplicate_tool_source, encoding="utf-8")

    monkeypatch.setattr(config_mod.config, "REACHY_MINI_CUSTOM_PROFILE", config_mod.LOCKED_PROFILE)
    monkeypatch.setattr(config_mod.config, "PROFILES_DIRECTORY", config_mod.DEFAULT_PROFILES_DIRECTORY)
    monkeypatch.setattr(config_mod.config, "TOOLS_DIRECTORY", external_tools_root)
    monkeypatch.setattr(config_mod.config, "AUTOLOAD_EXTERNAL_TOOLS", True)

    with pytest.raises(RuntimeError, match="Duplicate Tool.name values detected"):
        _reload_core_tools()


def test_forced_tool_registry_reload_does_not_duplicate_shared_tool(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Reloading the registry should not duplicate an already imported shared tool."""
    monkeypatch.setattr(config_mod.config, "REACHY_MINI_CUSTOM_PROFILE", config_mod.LOCKED_PROFILE)
    monkeypatch.setattr(config_mod.config, "PROFILES_DIRECTORY", config_mod.DEFAULT_PROFILES_DIRECTORY)
    monkeypatch.setattr(config_mod.config, "TOOLS_DIRECTORY", None)
    monkeypatch.setattr(config_mod.config, "AUTOLOAD_EXTERNAL_TOOLS", False)

    core_tools_mod = _reload_core_tools()
    core_tools_mod.initialize_tools(force=True)

    assert "move_head" in core_tools_mod.ALL_TOOLS


def test_tool_registry_reads_wait_for_forced_reload(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Spec readers should observe one complete registry generation during reload."""
    monkeypatch.setattr(config_mod.config, "REACHY_MINI_CUSTOM_PROFILE", config_mod.LOCKED_PROFILE)
    monkeypatch.setattr(config_mod.config, "PROFILES_DIRECTORY", config_mod.DEFAULT_PROFILES_DIRECTORY)
    monkeypatch.setattr(config_mod.config, "TOOLS_DIRECTORY", None)
    monkeypatch.setattr(config_mod.config, "AUTOLOAD_EXTERNAL_TOOLS", False)
    core_tools_mod = _reload_core_tools()

    reload_entered = threading.Event()
    release_reload = threading.Event()
    read_started = threading.Event()
    read_tool_names = core_tools_mod._read_profile_tool_names

    def pause_profile_read(instance_path: str | Path | None) -> list[str]:
        if not reload_entered.is_set():
            reload_entered.set()
            assert release_reload.wait(timeout=1.0)
        return read_tool_names(instance_path)

    def read_specs() -> list[dict[str, object]]:
        read_started.set()
        return core_tools_mod.get_tool_specs()

    monkeypatch.setattr(core_tools_mod, "_read_profile_tool_names", pause_profile_read)

    with ThreadPoolExecutor(max_workers=2) as executor:
        reload_future = executor.submit(core_tools_mod.initialize_tools, force=True)
        try:
            assert reload_entered.wait(timeout=1.0)
            read_future = executor.submit(read_specs)
            assert read_started.wait(timeout=1.0)
            with pytest.raises(TimeoutError):
                read_future.result(timeout=0.1)
        finally:
            release_reload.set()
        reload_future.result(timeout=1.0)
        spec_names = {spec["name"] for spec in read_future.result(timeout=1.0)}

    assert "move_head" in spec_names
    assert spec_names == set(core_tools_mod.get_tools())
