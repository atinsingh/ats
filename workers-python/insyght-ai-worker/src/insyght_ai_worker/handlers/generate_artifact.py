"""generate_artifact: `ai.artifact.requested` events → application-service callback (was ai-artifact-worker).

The result is a draft artifact that a recruiter reviews. Nothing here rejects, advances or
contacts a candidate.
"""

from __future__ import annotations

import logging
from collections.abc import Callable
from typing import Any

import orjson

from insyght_ai_worker.config import Settings
from insyght_ai_worker.gateway import AiGateway, GeneratedArtifact
from insyght_ai_worker.runtime import Handler, Outgoing

log = logging.getLogger("insyght-ai-worker.generate_artifact")

# (path, tenant_id, json body) -> None. Raises on a non-2xx response.
PostFn = Callable[[str, str, dict[str, Any]], None]
# (path, tenant_id) -> json body, or None on 404/409 (nothing left to do). Raises on other errors.
FetchFn = Callable[[str, str], dict[str, Any] | None]

#: Kinds whose inputs hold an email body: the event never carries them, the worker reads them
#: from application-service, so the body does not sit in the outbox or on Kafka (IATS-273).
FETCHED_INPUT_KINDS = frozenset({"CLIENT_REPLY_DECISION"})


class InputsGone(Exception):
    """The artifact is gone or no longer pending: skip it, with no failure callback."""


#: Only these canonical errors mean "nothing left to do". Any other 404/409 (a missing route, a proxy
#: page, another code) is a real failure and goes through the failure callback.
_GONE_CODES = {404: "AI_ARTIFACT_NOT_FOUND", 409: "AI_ARTIFACT_NOT_PENDING"}


def _gone(status: int, content: bytes) -> bool:
    expected = _GONE_CODES.get(status)
    if expected is None:
        return False
    try:
        body = orjson.loads(content)
    except orjson.JSONDecodeError:
        return False
    error = body.get("error") if isinstance(body, dict) else None
    return isinstance(error, dict) and error.get("code") == expected


def http_fetcher(base_url: str, token: str) -> FetchFn:
    def fetch(path: str, tenant_id: str) -> dict[str, Any] | None:
        import httpx

        res = httpx.get(
            f"{base_url.rstrip('/')}{path}",
            headers={"Authorization": f"Bearer {token}", "X-Jobocate-Tenant-Id": tenant_id},
            timeout=30.0,
            follow_redirects=False,
        )
        if _gone(res.status_code, res.content):
            return None
        if res.status_code >= 300:
            # Never the response body: it may hold the email.
            raise RuntimeError(f"inputs fetch failed: {res.status_code}")
        return orjson.loads(res.content)

    return fetch


def http_poster(base_url: str, token: str) -> PostFn:
    def post(path: str, tenant_id: str, body: dict[str, Any]) -> None:
        import httpx

        res = httpx.post(
            f"{base_url.rstrip('/')}{path}",
            headers={
                "Authorization": f"Bearer {token}",
                "X-Jobocate-Tenant-Id": tenant_id,
                "Content-Type": "application/json",
            },
            content=orjson.dumps(body),
            timeout=30.0,
            follow_redirects=False,
        )
        if res.status_code >= 400:
            raise RuntimeError(f"callback failed: {res.status_code} {res.text}")

    return post


def _fetch_inputs(fetch: FetchFn | None, artifact_id: str, tenant_id: str) -> dict[str, Any]:
    if fetch is None:
        raise RuntimeError("no inputs fetcher configured")
    body = fetch(f"/internal/v1/ai-artifacts/{artifact_id}/inputs", tenant_id)
    if body is None:
        raise InputsGone()
    inputs = body.get("inputs") if isinstance(body, dict) else None
    if not isinstance(inputs, dict):
        raise TypeError("inputs response had no inputs object")
    return inputs


def process_event(raw: str, gateway: AiGateway, post: PostFn, fetch: FetchFn | None = None) -> None:
    try:
        evt = orjson.loads(raw)
    except orjson.JSONDecodeError as ex:
        log.warning("event_unparseable err=%s", ex)
        return
    if evt.get("type") != "ai.artifact.requested":
        return
    artifact_id = evt.get("artifact_id")
    tenant_id = evt.get("tenant_id")
    kind = evt.get("kind", "")
    if not artifact_id or not tenant_id or not kind:
        log.warning("event_malformed artifact_id=%s kind=%s", artifact_id, kind)
        return

    context = {
        "subject_entity_type": evt.get("subject_entity_type"),
        "subject_entity_id": evt.get("subject_entity_id"),
        "related_application_id": evt.get("related_application_id"),
        "related_job_id": evt.get("related_job_id"),
    }
    try:
        # For these kinds any inputs on the event are ignored: always read them fresh.
        inputs = (
            _fetch_inputs(fetch, artifact_id, tenant_id)
            if kind in FETCHED_INPUT_KINDS
            else evt.get("inputs") or {}
        )
        result: GeneratedArtifact = gateway.generate_artifact(
            tenant_id=tenant_id, kind=kind, inputs=inputs, context=context
        )
        post(
            f"/internal/v1/ai-artifacts/{artifact_id}/result",
            tenant_id,
            result.to_payload(idempotency_key=evt.get("event_id")),
        )
        log.info("artifact_dispatched id=%s kind=%s", artifact_id, kind)
    except InputsGone:
        log.info("artifact_skipped_inputs_gone id=%s kind=%s", artifact_id, kind)
    except Exception as ex:
        log.exception("artifact_failed id=%s kind=%s", artifact_id, kind)
        try:
            post(f"/internal/v1/ai-artifacts/{artifact_id}/failure", tenant_id, {"reason": str(ex)[:1000]})
        except Exception:
            log.exception("artifact_failure_callback_failed id=%s", artifact_id)


def build(
    settings: Settings, gateway: AiGateway, post: PostFn | None = None, fetch: FetchFn | None = None
) -> Handler:
    post = post or http_poster(settings.application_service_url, settings.internal_token)
    fetch = fetch or http_fetcher(settings.application_service_url, settings.internal_token)

    def handle(raw: str) -> list[Outgoing]:
        process_event(raw, gateway, post, fetch)
        return []

    return Handler(
        name="generate_artifact",
        in_topic=settings.artifact_in_topic,
        group=settings.artifact_group,
        handle=handle,
    )
