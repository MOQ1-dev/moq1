"""Errors of the SDK generator. Every failure to generate is an ``SdkError`` (CLI exit code 2)."""

from __future__ import annotations


class SdkError(Exception):
    """The SDK cannot be generated (bad root, unknown target, bad spec or example)."""
