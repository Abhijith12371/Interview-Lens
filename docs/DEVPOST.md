# InterviewLens: the AI does the reading, the founder does the thinking

**Tagline:** Quote-verified customer-interview synthesis for founders, with two human checkpoints. Free and open-weight models only.

**Links:** [Demo video](YOUTUBE_OR_VIMEO_LINK) · [Code repository](https://github.com/Abhijith12371/Interview-Lens) · [Architecture](docs/architecture.svg)

---

## Inspiration

Customer discovery is the step founders skip most, and get most wrong. After five interviews you have pages of notes and about two hours of tedious work before you can say anything: re-read, pull quotes, tag them, cluster them, write it up, plan the next questions. So founders decide from memory, and memory keeps the quotes that agree with them.

We wanted an agent that removes the tedium **and** makes confirmation bias harder, not easier.

## What it does

InterviewLens takes a hypothesis and raw interview notes and:

1. **Extracts** pains, workarounds, willingness-to-pay signals, objections and other needs. Each one comes with a **verbatim quote**, a stance (supports / contradicts / neutral) and the agent's reasoning.
2. **Verifies every quote with code**, word for word, against what the *interviewee* said. Invented quotes are flagged ⚠. So is the founder's own question being passed off as customer evidence.
3. **Flags leading and hypothetical questions** ("Don't you find…?", "Would you pay…?") in the founder's interviewing.
4. 🧑 **Human checkpoint 1:** the founder approves, edits, re-classifies or rejects every card and can add what the agent missed. Unverified quotes can't be approved without "I checked this myself".
5. **Synthesizes** only the approved evidence: themes, evidence for **and against**, a *leaning* with confidence, a **devil's advocate**, blind spots, and next questions about *past behaviour*.
6. **Code guardrails:** metrics computed by code, invented citations removed, theme strength recomputed from real interview coverage, confidence capped for small samples.
7. 🧑 **Human checkpoint 2:** the founder picks Persevere / Refine / Pivot / Drop and **must write a rationale** before exporting. Overrides of the agent are recorded.
8. Exports a Markdown or JSON report with the full evidence log. **No external actions**, ever.

## How we built it

- **Node.js** server with **zero dependencies** and a **vanilla JS** front-end. Clone and run `node server.js`.
- Any **OpenAI-compatible free endpoint**: Groq free tier with `llama-3.3-70b-versatile` (default), **DeepSeek-R1** open-weight running locally through Ollama, OpenRouter `:free` models, or any other Ollama model. There's also an offline no-AI mode so anyone can try the interface instantly.
- An optional **paid** DeepSeek API provider exists for founders who already pay for it. It is off by default, flagged in red in the app, and not used for this entry.
- **N + 1 model calls per run** (one per interview, plus synthesis), about 1,700 tokens per interview.
- The trust layer is deliberately **not AI**: quote verification, metrics and citation checks are plain code, so the founder doesn't have to trust the model.
- AI-assisted building: Claude Code helped write the code and docs (declared in the AI Disclosure).

## Challenges

- **Small open models invent quotes.** Instead of hoping they don't, we verify every quote and make the human resolve the ones that fail. In our local llama3.2 test, the verifier caught 1 invented quote out of 22.
- **Models inflate patterns** ("strong theme" from one interview), so strength is recomputed by code.
- **Free-tier rate limits:** limited concurrency, plus automatic backoff on HTTP 429.
- **Making the human checkpoint real, not a rubber stamp:** every card has to be resolved, bulk-approve only covers verified quotes, and the decision needs a written rationale.

## Accomplishments

- Works end to end on a **3B open-weight model on a laptop**, with no internet and no key.
- Every claim in the final report traces back to a quote you can click.

## What we learned

The most useful thing an AI can do in customer discovery isn't to give answers. It's to make disagreeing with it cheap and to show you the evidence against you.

## What's next

Audio transcription with open-weight Whisper; comparing interview rounds over time; segment tagging to catch sampling bias.

---

## Time-Saved Report

| | Manual synthesis | With InterviewLens |
|---|---|---|
| 5 interviews | ~145 min (≈ 29 min each: re-read, tag quotes, cluster, write up) | ~15–20 min (about 1 min of agent time, ~10 min human review, ~5 min decision) |
| Saving | | **~125 min (≈ 85%)** per batch of 5 interviews |

The app times each run, including the human review, and shows the estimate next to the actual time. Details: `docs/TIME_SAVED.md`.

## Human Judgment

- **The agent:** reads, extracts, classifies, cross-checks, synthesizes, argues the opposite, and suggests questions.
- **Code:** verifies quotes, computes the facts, removes invented citations.
- **The human decides:** which evidence is real and relevant (checkpoint 1), and whether to persevere, refine, pivot or drop, with a written reason (checkpoint 2).
- **Why:** the founder was in the room and knows context the notes don't hold (tone, sarcasm, segment fit). The decision depends on runway, team and conviction. And writing the rationale next to the evidence against you *is* the critical-thinking step.

Details: `docs/HUMAN_JUDGMENT.md`.

## Responsible AI

- **Data:** only what the founder pastes. The sample interviews are synthetic. No storage, no tracking.
- **Privacy:** emails, phone numbers and URLs are redacted in the browser before any model call. A fully local Ollama mode is available for sensitive interviews.
- **Known limitations:** quote verification checks that the words exist, not that they're in context. Small models misclassify. Speaker detection relies on `Q:` prefixes. Tested in English.
- **Bias:** the design targets founder confirmation bias. Model sycophancy and over-weighting of vivid quotes are reduced but not eliminated. The agent can't see who wasn't interviewed.
- **Failure cases:** invented quotes, invented citations, inflated patterns, broken JSON and rate limits are all detected and handled. See the table in `docs/RESPONSIBLE_AI.md`.

## AI Disclosure Statement

| Model / tool | Provider | Role | Plan | Calls / tokens per run |
|---|---|---|---|---|
| Llama 3.3 70B Versatile | Groq | Extraction + synthesis (default) | Free tier | N + 1 calls; ≈ 1,700 tokens per interview |
| DeepSeek-R1 7B | Local, Ollama | Alternative, fully local | Open-weight (MIT) | same |
| Gemma 4 31B `:free` | OpenRouter | Alternative | Free model | same |
| Llama 3.2 3B (or any Ollama model) | Local, Ollama | Alternative, fully local | Open-weight | same; measured 6 calls / 8,321 tokens for 5 interviews |
| Deterministic JS | — | Quote verification, metrics, guardrails, redaction | — | 0 |
| Claude Code (Claude Opus 5.5, Anthropic) | Anthropic | **Building only**: helped write code and docs. Not used at runtime. | — | — |

No paid AI at runtime in the entry. An optional paid DeepSeek API provider exists in the code, off by default, and is not used for the demo or judging. No keys in the repo. Full statement: `docs/AI_DISCLOSURE.md`.

## How judges can test it for free

```bash
git clone https://github.com/Abhijith12371/Interview-Lens.git && cd Interview-Lens
node server.js        # Node 18+, no npm install. Opens in offline mode.
# For the real agent: copy .env.example to .env, add a free Groq key (console.groq.com/keys), restart
```

Open <http://localhost:3000> → **Load sample** → run through both checkpoints.

## Built with

`node.js` · `javascript` · `html` · `css` · `llama-3.3` · `groq` · `ollama` · `openrouter`
