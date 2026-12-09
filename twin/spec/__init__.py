"""Protocol specs: load platform and device YAML, resolve `extends`, validate.

Public entry points:
- ``load_device(device_id)`` / ``load_spec(path)``: merged spec as plain dicts.
- ``find_root()``: the repository (or data) root holding ``platforms/`` and ``devices/``.
- ``moq1.spec.validate``: ``validate_path`` / ``validate_all`` (schema and semantic rules).
"""

from moq1.spec.loader import (
    SpecError,
    device_path,
    find_root,
    list_devices,
    list_platforms,
    load_device,
    load_spec,
    merge_spec,
    platform_path,
    read_yaml,
    resolve_target,
)

__all__ = [
    "resolve_target",
    "SpecError",
    "device_path",
    "find_root",
    "list_devices",
    "list_platforms",
    "load_device",
    "load_spec",
    "merge_spec",
    "platform_path",
    "read_yaml",
]
