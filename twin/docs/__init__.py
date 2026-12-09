"""Documentation generator: protocol pages, command pages, protocol.txt, llms.txt block, catalog.

Public entry points: ``generate(root)``, ``write(root)``, ``check(root)``.
"""

from moq1.docs.core import DocsError, Report, check, generate, write

__all__ = ["DocsError", "Report", "check", "generate", "write"]
