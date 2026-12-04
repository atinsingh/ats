# insyght-ai-worker

The one Python worker (ADR-0001, IATS-151). It replaces `resume-parser-worker`, `embedding-worker` and
`ai-artifact-worker`, and keeps their topics, consumer groups and environment variables.

| Handler | Consumes (group) | Produces | Model call |
|---|---|---|---|
| `parse_resume` | `jobocate.resume.raw` (`jobocate-resume-parser`) | `jobocate.resume.parsed` | none yet (regex and heuristics) |
| `embed` | `jobocate.embedding.request` (`jobocate-embedding-worker`) | `jobocate.embedding.ready` | `AiGateway.embed` |
| `generate_artifact` | `jobocate.ai.artifact.events` (`jobocate-ai-artifact-worker`) | POST to application-service `/internal/v1/ai-artifacts/{id}/result` or `/failure` | `AiGateway.generate_artifact` |

`parse_resume` reads PDF and .docx files (paragraphs, tables, headers and footers) with pypdf and python-docx,
which are required dependencies. The format comes from the file's bytes. A file it can't read (scanned PDF with
no text layer, old .doc, damaged file, storage error) is sent as a failed parse with a plain-English reason, so the
resume shows as FAILED rather than as parsed with nothing in it. Event ids are stable per resume, parser version
and outcome, so replays are dropped by candidate-service. OCR for scanned PDFs is not built yet.

Each parsed resume also carries `structured.trust_signals` (`resume/trust.py`): deterministic checks for hidden
instructions aimed at AI screeners, invisible characters, impossible or overlapping job dates, keyword stuffing and
throwaway or many email addresses. Every signal has a severity, a plain-English reason, and the line numbers and text
it came from. Signals are evidence for a recruiter; nothing is rejected or ranked on them.

Handlers never call a model provider directly. They call `gateway.AiGateway`. Until the AI gateway (IATS-104) exists,
the only implementation is `StubGateway`, which returns deterministic output and needs no keys or network.
Generated artifacts are drafts for a recruiter to review; this worker never rejects, advances or contacts a candidate.

## Run

```bash
python -m venv .venv && . .venv/bin/activate && pip install -e ".[dev]"
python -m insyght_ai_worker                                  # every handler, one consumer thread each
INSYGHT_AI_WORKER_HANDLERS=parse_resume python -m insyght_ai_worker
```

| Variable | Default |
|---|---|
| `KAFKA_BOOTSTRAP_SERVERS` | `localhost:19092` |
| `INSYGHT_AI_WORKER_HANDLERS` | `parse_resume,embed,generate_artifact` |
| `AI_GATEWAY` (or the old `AI_ARTIFACT_PROVIDER`) | `stub` |
| `APPLICATION_SERVICE_INTERNAL_URL` | `http://localhost:8084` |
| `JOBOCATE_INTERNAL_TOKEN` | dev token |
| `JOBOCATE_S3_ENABLED`, `S3_*` | see `resume/storage.py` |
| Topic and group overrides | the old names, for example `KAFKA_TOPIC_RESUME_RAW`, `KAFKA_GROUP_EMBEDDING_WORKER` |

## Test

```bash
ruff check . && PYTHONPATH=src pytest
```

The tests drive the real consume loop with fake Kafka clients. `tests/test_kafka_adapter.py` checks the values we pass
to kafka-python against its real types.
