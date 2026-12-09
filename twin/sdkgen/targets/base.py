"""Base class of an SDK target (a language the SDK is generated for)."""

from __future__ import annotations

from moq1.sdkgen.model import SdkModel


class Target:
    """A target turns the neutral model into files.

    ``render`` returns ``{path relative to the output directory (posix): text}``. Every path must
    sit under one of ``generated_dirs``: ``moq1 sdk --check`` treats those folders as owned by
    the generator, so a file there that is not rendered counts as extra.
    """

    name = "abstract"
    default_out = ""  # relative to the repo root
    generated_dirs: tuple[str, ...] = ()

    def render(self, model: SdkModel) -> dict[str, str]:
        raise NotImplementedError
