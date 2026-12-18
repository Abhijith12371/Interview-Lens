# Time-Saved Report

**Task:** turning raw customer-interview notes into an evidence-based "is my hypothesis holding?" decision, plus the next round of interview questions. This is the *synthesis* step of customer discovery. It comes after the interviews themselves, which stay human.

## Before: manual synthesis

Standard practice (affinity mapping / "interview snapshot") for one 20–30-minute interview with typed notes:

| Step | Time per interview |
|---|---|
| Re-read the notes, highlight key passages | ~8 min |
| Copy quotes onto a tagging sheet or sticky notes, label them (pain, workaround, price…) | ~10 min |
| Compare and cluster across interviews (share of the total) | ~6 min |
| Write the summary and draft the next questions (share of the total) | ~5 min |
| **Total** | **~29 min per interview** |

**5 interviews ≈ 2 h 25 min.** In practice founders often skip this step entirely and decide from memory. That is exactly where confirmation bias comes in.

## After: with InterviewLens

| Step | Who | Time (5 interviews) |
|---|---|---|
| Paste notes + hypothesis | Human | ~1 min |
| Extraction + quote verification | Agent | ~15–30 s on Groq · ~2–3 min on local CPU (Ollama, measured) |
| **Checkpoint 1: review ~20–25 evidence cards** (≈ 20–30 s each) | Human | ~8–12 min |
| Synthesis | Agent | ~5–10 s on Groq · ~45 s on local CPU (measured) |
| Read the synthesis + **checkpoint 2: decide and write rationale** | Human | ~5 min |
| **Total** | | **≈ 15–20 min** |

## Result

| | Manual | InterviewLens | Saved |
|---|---|---|---|
| 5 interviews | ~145 min | ~15–20 min | **~125 min (≈ 85%)** |
| 10 interviews | ~290 min | ~25–30 min | **~260 min (≈ 90%)** |

The time saved is not spent on nothing. About **two-thirds of the remaining time is the human review**, which we deliberately keep, because that is where the founder's judgment lives.

## How we measure it

- The app has a built-in **timer** that runs from "Extract evidence" to the report export. It includes the human review. The final screen and the report show: actual run time, the manual baseline (29 min × number of interviews), and the estimated time saved.
- The manual baseline is an estimate built from the step breakdown above. *[Team: replace or confirm it with your own measurement. Time yourselves doing one sample interview by hand, then the same one with the tool, and put the numbers here.]*
- Measured agent runtimes above come from our test runs on the 5-interview sample: llama3.2 3B on a laptop CPU via Ollama, and the offline mode.
