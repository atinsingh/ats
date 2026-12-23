"""AI drafts from a real model through a LiteLLM proxy (OpenAI-compatible `/v1/chat/completions`).

Everything this returns is a draft: application-service keeps every candidate- or client-facing
kind in READY_FOR_REVIEW until a person approves it, whatever the gateway does.
"""

from __future__ import annotations

import logging
import re
from collections.abc import Callable, Mapping
from typing import Any

import httpx

from insyght_ai_worker import reply_decision
from insyght_ai_worker.gateway import Embedding, GeneratedArtifact, StubGateway
from insyght_ai_worker.prompts import (
    PROMPT_VERSION,
    build_messages,
    known_kind,
    prompt_version,
)

log = logging.getLogger("insyght-ai-worker.litellm")

#: Longest draft kept, in characters. Matches the 8000-character call-note limit in Java.
MAX_OUTPUT_CHARS = 8000
#: Room for a draft plus the thinking current models do first, which counts against the same limit.
MAX_TOKENS = 8000

PostJson = Callable[[str, dict[str, str], dict[str, Any], float], Mapping[str, Any]]


class LiteLlmError(RuntimeError):
    """The model call failed or returned nothing usable. The handler reports the draft as failed."""


def _httpx_post(url: str, headers: dict[str, str], body: dict[str, Any], timeout_s: float) -> Mapping[str, Any]:
    resp = httpx.post(url, headers=headers, json=body, timeout=timeout_s)
    if resp.status_code >= 400:
        # Never log the body we sent: it holds resume and call-note text.
        raise LiteLlmError(f"LiteLLM returned HTTP {resp.status_code}")
    return resp.json()


def _numbers(text: str) -> set[str]:
    return set(re.findall(r"\d+", text))


class LiteLlmGateway:
    prompt_version = PROMPT_VERSION

    def __init__(
        self,
        *,
        base_url: str,
        model: str,
        api_key: str | None = None,
        timeout_s: float = 60.0,
        post: PostJson | None = None,
    ) -> None:
        self.url = base_url.rstrip("/") + "/v1/chat/completions"
        self.model = model
        self.api_key = api_key
        self.timeout_s = timeout_s
        self._post = post or _httpx_post
        self._stub = StubGateway()

    def generate_artifact(
        self,
        *,
        tenant_id: str,
        kind: str,
        inputs: Mapping[str, Any],
        context: Mapping[str, Any],
    ) -> GeneratedArtifact:
        draft = self._draft(tenant_id=tenant_id, kind=kind, inputs=inputs, context=context)
        if kind == reply_decision.KIND:
            # Whatever the model wrote, only the one allowed shape goes back to the app.
            return GeneratedArtifact(
                output_text=reply_decision.to_json(reply_decision.normalise(draft.output_text, inputs)),
                output_s3_key=None,
                model_version=draft.model_version,
                prompt_version=draft.prompt_version,
            )
        if kind != "CALL_NOTE":
            return draft
        # Smaller models now and then lose a rate or a date. One more try, then no note at all.
        spoken = _numbers(str(inputs.get("notes") or ""))
        if spoken <= _numbers(draft.output_text or ""):
            return draft
        log.warning("call_note_lost_a_number tenant=%s", tenant_id)
        draft = self._draft(tenant_id=tenant_id, kind=kind, inputs=inputs, context=context)
        if spoken <= _numbers(draft.output_text or ""):
            return draft
        raise LiteLlmError("The call note left out a number from the recruiter's notes")

    def _draft(
        self,
        *,
        tenant_id: str,
        kind: str,
        inputs: Mapping[str, Any],
        context: Mapping[str, Any],
    ) -> GeneratedArtifact:
        if not known_kind(kind):
            raise LiteLlmError(f"No prompt for artifact kind {kind!r}")
        headers = {"Content-Type": "application/json"}
        if self.api_key:
            headers["Authorization"] = f"Bearer {self.api_key}"
        body: dict[str, Any] = {
            "model": self.model,
            "messages": build_messages(kind, inputs, context),
            "max_tokens": MAX_TOKENS,
            # Per-firm spend and audit in LiteLLM. Only ids, never names or resume text.
            "user": tenant_id,
            "metadata": {"tags": [f"tenant:{tenant_id}", f"kind:{kind}", f"prompt:{prompt_version(kind)}"]},
        }
        try:
            data = self._post(self.url, headers, body, self.timeout_s)
        except httpx.HTTPError as e:
            raise LiteLlmError(f"LiteLLM unreachable: {type(e).__name__}") from e
        try:
            choice = data["choices"][0]
            text = choice["message"]["content"]
            finish = choice.get("finish_reason")
        except (KeyError, IndexError, TypeError) as e:
            raise LiteLlmError("LiteLLM response had no draft text") from e
        if finish in ("length", "content_filter"):
            # A draft that stops mid-sentence, or was declined, must not look finished.
            raise LiteLlmError(f"The model stopped early ({finish})")
        if not isinstance(text, str) or not text.strip():
            raise LiteLlmError("LiteLLM returned an empty draft")
        text = text.strip()
        if len(text) > MAX_OUTPUT_CHARS:
            text = text[:MAX_OUTPUT_CHARS]
        model_used = str(data.get("model") or self.model)
        log.info("litellm_draft tenant=%s kind=%s model=%s chars=%d", tenant_id, kind, model_used, len(text))
        return GeneratedArtifact(
            output_text=text,
            output_s3_key=None,
            model_version=f"litellm:{model_used}",
            prompt_version=prompt_version(kind),
        )

    def embed(self, *, tenant_id: str, text: str) -> Embedding:
        # The search index is built for the stub's vector size; real embeddings come with that move.
        return self._stub.embed(tenant_id=tenant_id, text=text)
