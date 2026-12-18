# InterviewLens

**A customer-discovery agent for early-stage founders.** Paste your raw interview notes and your hypothesis. InterviewLens extracts quote-backed evidence for *and against* your idea, checks every quote word-for-word against your notes, lets **you** approve what counts, then synthesizes patterns, plays devil's advocate and drafts your next interview questions. **You** make the decision — and write down why.

> Built for the *AI Agents for Founders Challenge* (HETIC, 2026). Runs only on free / open-weight models.

![Architecture](docs/architecture.svg)

## Why

After 5 customer interviews a founder has ~2 hours of work before they can say anything: re-read the notes, pull out quotes, tag them, cluster them across interviews, write a summary, draft the next questions. It's tedious, so it gets skipped — and founders end up remembering the quotes that confirm what they already believe.

InterviewLens does the tedious part in about a minute and spends the saved time on what matters: making the founder look at the evidence, especially the evidence against them.

## What makes it trustworthy

| Risk with AI | What InterviewLens does |
|---|---|
| Invented quotes | Every quote is matched against the interviewee's own words by code, not by the model. Status: ✓ verified · ≈ partial · ⚠ not found · ⚠ *your* words (the founder's question was quoted as customer evidence). Unverified quotes cannot be approved without an explicit "I checked this myself". |
| Confirmation bias | The model is told disconfirming evidence is the most valuable kind; the synthesis has "evidence against", a devil's advocate, and blind spots. |
| Leading questions | Founder questions like *"Don't you find X frustrating?"* or *"Would you pay for…?"* are flagged — answers to them are weak evidence. |
| Inflated patterns | Theme strength is recomputed by code from how many *different* interviews back it (3+ = strong). Citation ids the model invents are removed and reported. Confidence is capped below "high" with fewer than 5 interviews. |
| AI deciding for you | The agent gives a *leaning*. The founder picks Persevere / Refine / Pivot / Drop and must write a rationale before the report can be exported. Overrides are recorded. |
| Privacy | Emails, phone numbers and URLs are redacted in the browser before anything is sent to a model. Nothing is stored server-side. Ollama mode keeps everything on your machine. |

## Quick start (2 minutes, free)

Requirements: **Node.js 18+**. No `npm install` — zero dependencies.

```bash
git clone https://github.com/Abhijith12371/Interview-Lens.git
cd Interview-Lens
cp .env.example .env          # then edit .env (see below)
node server.js                # open http://localhost:3000
```

Click **Load sample** to try 5 synthetic interviews.

### Pick a free model (edit `.env`)

| Option | Setup | Notes |
|---|---|---|
| **Groq free tier** (default) | Get a free key at <https://console.groq.com/keys> (no card). Set `LLM_PROVIDER=groq` and `LLM_API_KEY=...` | `llama-3.3-70b-versatile`, open-weight, ~15 s per run. |
| **DeepSeek-R1, local** | Install <https://ollama.com>, run `ollama pull deepseek-r1:7b`. `LLM_PROVIDER=deepseek` | Open-weight (MIT licence), no key, no account, **no data leaves your machine**. Slow on a laptop CPU. |
| **OpenRouter free models** | Free key at <https://openrouter.ai/keys>. `LLM_PROVIDER=openrouter` | Uses a `:free` model (default `google/gemma-4-31b-it:free`). The free list changes; check <https://openrouter.ai/models?max_price=0>. At the time of writing there is no free DeepSeek model there. |
| **Other Ollama models** | `ollama pull llama3.2`, `LLM_PROVIDER=ollama` | Any local open-weight model; set `LLM_MODEL`. |
| **Offline mode** | `LLM_PROVIDER=mock` (default if no key is set) | **No AI**, keyword heuristics only. For trying the UI with zero setup. Clearly labelled in the app. |

Any other OpenAI-compatible free endpoint works too: set `LLM_BASE_URL`, `LLM_MODEL`, `LLM_API_KEY`.

#### Optional, paid: DeepSeek API

`LLM_PROVIDER=deepseek-api` with a key from <https://platform.deepseek.com> uses `deepseek-chat` on DeepSeek's **pay-per-token** API. It is there for founders who already pay for it. It is **not** part of the challenge entry: the demo, the judging setup and every number in our docs use the free options above. When it is active, the app shows a red "paid model" banner and the exported report says so.

## For judges: test it at no cost

1. Install Node 18+, clone the repo, `node server.js` → <http://localhost:3000>, **Load sample**, click through. That works instantly in offline mode.
2. For the real agent: create a free Groq key (1 minute, no credit card), `cp .env.example .env`, paste the key into `LLM_API_KEY`, restart.
   Prefer no account at all? Install Ollama, `ollama pull deepseek-r1:7b`, and set `LLM_PROVIDER=deepseek`.
3. Tests: `node test/run-test.js` (guardrail unit tests) and, with the server running, `node test/run-test.js --e2e` (full run against your configured model).

## How a run works

1. **Input** — hypothesis + notes (`### Name` starts an interview; lines starting `Q:` are your questions).
2. **Extract** — one model call per interview → insights (type, stance, severity, verbatim quote, reasoning) + leading-question flags.
3. **Verify** — code checks each quote against the interviewee's words.
4. **🧑 Human checkpoint 1** — approve / edit / re-classify / reject every card; add what the agent missed. Synthesis is locked until 0 cards are pending.
5. **Synthesize** — one call on *approved* insights only (with your notes) → themes, evidence for/against, leaning, devil's advocate, blind spots, next questions.
6. **Guardrails** — code computes the metrics, strips invented citations, recomputes theme strength.
7. **🧑 Human checkpoint 2** — you decide and justify. Then download a Markdown report (with full evidence log) or JSON.

The agent never sends emails, posts, or contacts anyone. Its only output is a file you download.

## Project docs

- [AI Disclosure Statement](docs/AI_DISCLOSURE.md)
- [Time-Saved Report](docs/TIME_SAVED.md)
- [Human Judgment](docs/HUMAN_JUDGMENT.md)
- [Responsible AI](docs/RESPONSIBLE_AI.md)
- [Architecture](docs/ARCHITECTURE.md)
- [Devpost project page text](docs/DEVPOST.md) · [3-minute demo script](docs/DEMO_SCRIPT.md)

## Project structure

```
server.js            Node server: prompts, LLM client, quote verification, guardrails, offline mode
public/              Front-end (index.html, app.js, style.css) — no build step
samples/             5 synthetic interviews for the demo
test/run-test.js     Unit tests + end-to-end run
docs/                Submission documents + architecture diagram
```

## License

MIT
