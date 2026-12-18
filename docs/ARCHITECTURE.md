# Architecture

![InterviewLens architecture](architecture.svg)

```mermaid
flowchart LR
  A[Founder: hypothesis + interview notes] --> B[Browser: redact emails/phones/URLs]
  B --> C[LLM: extract insights<br/>1 call per interview]
  C --> D[Code: verify every quote<br/>against interviewee's words]
  D --> E{{HUMAN CHECKPOINT 1<br/>approve / edit / reject each card}}
  E -->|approved only + founder notes| F[LLM: synthesize<br/>themes, for/against, leaning,<br/>devil's advocate, next questions]
  F --> G[Code: guardrails<br/>metrics, strip invented ids,<br/>recompute strength, cap confidence]
  G --> H{{HUMAN CHECKPOINT 2<br/>decision + written rationale}}
  H --> I[Download report .md / .json<br/>no external action]
```

## Components

| Component | File | Tech |
|---|---|---|
| Web UI (4 steps, both checkpoints, redaction, timer, export) | `public/index.html`, `public/app.js`, `public/style.css` | Vanilla HTML/CSS/JS, no build |
| API server: `/api/config`, `/api/extract`, `/api/synthesize` | `server.js` | Node.js 18+, zero dependencies |
| LLM client | `chatJSON()` in `server.js` | OpenAI-compatible `/chat/completions`, JSON mode with fallback, 429 backoff |
| Quote verifier | `verifyQuote()` | Normalized substring match, then token-window overlap (≥ 80% = partial). Speaker split on `Q:` / `Interviewer:` / `Me:` / `Founder:` |
| Guardrails | `computeMetrics()`, `sanitizeSynthesis()` | Deterministic JS |
| Offline mode | `mockExtract()`, `mockSynthesize()` | Keyword heuristics, no AI |

## Data flow and state

- **Stateless server.** Each request carries everything it needs. Nothing is persisted.
- **State lives in the browser tab** until it's exported.
- **Model calls per run:** N (interviews) + 1. Extraction runs with concurrency 2 to stay inside free-tier rate limits.
