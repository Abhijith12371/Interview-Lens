# AI Disclosure Statement

## 1. Models used at runtime (inside the agent)

The agent talks to one OpenAI-compatible endpoint, chosen by the user in `.env`. Every option listed in this table is free. One optional paid provider is declared separately below.

| Model | Provider | Role in the agent | Plan | Default? |
|---|---|---|---|---|
| `llama-3.3-70b-versatile` (Meta Llama 3.3, open-weight) | Groq | Extraction (1 call per interview) and synthesis (1 call) | **Groq free tier**, no credit card | ✅ default |
| `deepseek-r1:7b` (DeepSeek-R1, open-weight, MIT licence) | Ollama, on the user's computer | Same | **Open-weight, local**, no account | optional |
| `google/gemma-4-31b-it:free` (open-weight) | OpenRouter | Same | **OpenRouter free model** (`:free` variant) | optional |
| `llama3.2` 3B (Meta, open-weight) or any Ollama model | Ollama, on the user's computer | Same | **Open-weight, local**, no account | optional (used for our test run) |
| none | — | Offline heuristic mode: keyword rules, no AI | — | fallback when no key is set |

No paid credits, paid plans or premium subscriptions are used or needed at runtime.

### Optional paid provider (not part of the entry)

The code also supports `LLM_PROVIDER=deepseek-api`, DeepSeek's **pay-per-token** API (`deepseek-chat`), for founders who already pay for it. We declare it here so nothing is hidden:

- It is **off by default** and is **not** used in the demo video, the judging setup, or any measurement in these docs.
- When it is active, the app shows a red "paid model" banner, the server prints a warning, and the exported report is marked as a paid run.
- Every feature works the same on the free options, so nobody needs it.

### Calls and tokens per run

Each run makes **N + 1 model calls** for N interviews: N extraction calls plus 1 synthesis call. The app shows the real token count for each run in the final screen and in the exported report.

**Measured** on the 5-interview sample (`samples/freelance-invoicing.txt`) with `llama3.2` via Ollama, 18 Dec 2026:

| Step | Calls | Prompt tokens | Completion tokens |
|---|---|---|---|
| Extract | 5 | 3,197 | 1,812 |
| Synthesize | 1 | 2,506 | 806 |
| **Total** | **6** | **5,703** | **2,618** → **≈ 8,300 tokens / run** |

Estimate for real use: about **1,700 tokens per interview**. A typical run of 5–10 interviews uses roughly 8,000–17,000 tokens, comfortably inside Groq's free daily limits (check current limits at <https://console.groq.com/settings/limits>). For heavy use, switch to `llama-3.1-8b-instant` on Groq (higher free limits) or to Ollama (no limits).

## 2. Non-AI components

- Quote verification, theme-strength recomputation, citation cleanup, metrics, confidence capping: **plain deterministic JavaScript** (`server.js`).
- Redaction of emails, phone numbers and URLs: **regular expressions in the browser**.
- No other third-party APIs, no database, no analytics, no tracking.

## 3. AI-assisted building (declared)

- **Claude Code (Anthropic, model Claude Opus 5.5)** helped write the code (server, front-end, tests), the prompts, the architecture diagram and the first drafts of these documents. The team reviewed, tested and edited the output.
- **Demo video:** the voice-over is synthetic speech from **Microsoft Edge neural text-to-speech** (voice "Andrew", via the open-source `edge-tts` tool, free). The script was written by the team with help from Claude Code. The screen recording is a real, unedited run of the agent (automated with Playwright; waiting time sped up and labelled on screen), and it was assembled with ffmpeg. See `video/`.
- The **5 sample interviews are synthetic**. They were written for the demo and are not real people.
- *[Team: add any other AI tools you used.]*

No AI tool used for building is called by the agent at runtime.

## 4. Secrets

No API keys are in the repository, the video or the exports. Keys live only in a local `.env` file, which is git-ignored. `.env.example` contains placeholders only.
