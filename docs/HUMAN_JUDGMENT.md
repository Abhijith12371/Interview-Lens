# Human Judgment

**Principle:** the agent does the reading, sorting and cross-checking. The founder decides what counts as evidence and what to do about it.

## What the agent does

- Reads every interview and proposes insights: pains, workarounds, willingness to pay, objections, other needs. Each comes with a verbatim quote, a stance (supports / contradicts / neutral), a severity and one sentence of reasoning.
- Flags the founder's own leading or hypothetical questions.
- After approval, it groups the evidence into themes, lists evidence for and against, suggests a *leaning* with a confidence level, argues the opposite (devil's advocate), names blind spots and proposes next questions about past behaviour.

## What the code does (so you don't have to trust the model)

- Checks every quote against the interviewee's words: verified, partial, not found, or "these are your words".
- Computes the counts (how many interviews support or contradict), removes citation ids the model invented, recomputes theme strength from real interview coverage, caps confidence for small samples, and prints warnings: small sample, no willingness-to-pay evidence, leading questions, low verification rate.

## What the human decides

| Checkpoint | Decision | How the UI enforces it |
|---|---|---|
| **1. Evidence review** | Which insights are real, how they're classified, which are irrelevant, what the agent missed | Every card must be approved or rejected before synthesis. Summary, type and stance can be edited. Quotes that aren't verified need an explicit *"I checked this against my notes myself"* before approval. The founder can add insights by hand. Founder notes go into the synthesis prompt. |
| **2. Decision** | Persevere / Refine & re-interview / Pivot / Drop, and **why** | The report cannot be exported until a decision is picked and a rationale of at least 30 characters is written. The agent's leaning is shown, never applied. Whether the founder agreed or **overrode** the agent is recorded in the report. |
| **2b. Next steps** | Which suggested questions to actually ask | Each question can be unticked. Only kept ones go into the report. |

## Why it is split this way

- **What counts as evidence depends on context the agent doesn't have.** Did the customer say it sarcastically? Was it after a leading question? Is this person even in the target segment? The founder was in the room; the model wasn't.
- **The go/pivot decision depends on things outside the interviews.** Runway, team skills, conviction, other data. A model reading 5 transcripts should not make that call, and a founder who outsources it learns nothing.
- **Writing the rationale is the critical-thinking step.** Making the founder put their reasoning in writing, next to the agent's leaning and the evidence against, turns a gut decision into a reviewable one that co-founders and mentors can challenge later.
- **The agent is designed to make disagreement easy.** Rejecting a card takes one click. Overrides aren't hidden; they're logged as a normal outcome.

## No external action

The agent never sends messages, contacts interviewees, posts anything or calls any service except the model endpoint. Its only output is a report the founder downloads.
