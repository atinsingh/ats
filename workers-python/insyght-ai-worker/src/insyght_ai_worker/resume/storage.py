"""S3 fetch helper for the parse_resume handler.

With `JOBOCATE_S3_ENABLED=false` (local dev and tests) nothing is downloaded and the handler
falls back to filename hints. With storage on, a failed download raises instead of pretending.
"""
from __future__ import annotations

import io
import logging
import os
from dataclasses import dataclass

log = logging.getLogger("insyght-ai-worker.resume.storage")


@dataclass(frozen=True)
class S3Settings:
    enabled: bool
    endpoint: str | None
    region: str
    access_key: str
    secret_key: str
    bucket: str

    @classmethod
    def from_env(cls) -> S3Settings:
        enabled = os.environ.get("JOBOCATE_S3_ENABLED", "true").lower() not in ("0", "false", "no")
        return cls(
            enabled=enabled,
            endpoint=os.environ.get("S3_ENDPOINT") or None,
            region=os.environ.get("S3_REGION", "us-east-1"),
            access_key=os.environ.get("S3_ACCESS_KEY", ""),
            secret_key=os.environ.get("S3_SECRET_KEY", ""),
            bucket=os.environ.get("S3_BUCKET_RESUMES", "jobocate-resumes"),
        )


class StorageReadError(RuntimeError):
    """The resume object could not be downloaded. The caller records a failed parse."""


def fetch_object_bytes(settings: S3Settings, object_key: str) -> bytes | None:
    """Download the resume. None when storage is turned off (local dev and tests).

    Any download error raises StorageReadError, so a resume is never marked parsed from nothing.
    """
    if not settings.enabled:
        return None
    try:
        import boto3  # type: ignore[import-not-found]
    except ImportError as e:
        raise StorageReadError("boto3 is not installed but JOBOCATE_S3_ENABLED is on") from e
    try:
        s3 = boto3.client(
            "s3",
            endpoint_url=settings.endpoint,
            aws_access_key_id=settings.access_key,
            aws_secret_access_key=settings.secret_key,
            region_name=settings.region,
        )
        buf = io.BytesIO()
        s3.download_fileobj(settings.bucket, object_key, buf)
        return buf.getvalue()
    except Exception as e:
        log.warning("s3 download failed key=%s err=%s", object_key, type(e).__name__)
        raise StorageReadError("could not download the resume from storage") from e
