"""Conformance vectors as one language-neutral JSON file, ``sdk/vectors/examples.json``.

Every SDK runtime (typescript, kotlin, later swift) loads this file and must decode the same
bytes to the same values and encode the same values to the same bytes. The content is the same
list the typescript target renders as ``EXAMPLES``.
"""

from __future__ import annotations

import json

from moq1.cliutil import to_jsonable
from moq1.sdkgen.model import SdkModel
from moq1.sdkgen.targets.base import Target


class VectorsTarget(Target):
    name = "vectors"
    default_out = "sdk"
    generated_dirs = ("vectors",)

    def render(self, model: SdkModel) -> dict[str, str]:
        vectors = [v for d in model.devices for v in d.vectors]
        text = json.dumps(to_jsonable(vectors), indent=1, ensure_ascii=False) + "\n"
        return {"vectors/examples.json": text}
