# Responsible AI

## Data used

- **Input:** only what the founder pastes in: a hypothesis and interview notes. No scraping, no external data sources, no training on user data.
- **Demo data:** `samples/freelance-invoicing.txt` contains 5 **synthetic** interviews written for this project. The names and quotes are fictional.
- **Models** are used as-is through their APIs. No fine-tuning.

## Privacy

- **Redaction before sending:** emails, phone numbers and URLs are replaced with `[email]`, `[phone]` and `[url]` in the browser before anything goes to the server or model. This is on by default, and the app says how many items were redacted.
- **No storage:** the server keeps nothing. No database, no logs of content, no analytics. Results live in the browser tab until the founder downloads them.
- **Fully local option:** with Ollama, interview data never leaves the founder's computer.
- **Cloud free tiers:** with Groq or OpenRouter, the redacted notes are sent to that provider and fall under its data policy. Free tiers may keep or use data differently from paid plans. **For sensitive interviews, use Ollama.** The README says this.
- **Consent:** founders should tell interviewees their notes may be processed by an AI tool. Names in headers (`### Léa…`) are not redacted automatically; use first names or codes ("P1").

## Known limitations

- **Small models make mistakes.** llama3.2 3B is usable, but it invents quotes more often, misclassifies stance, and gives shallow synthesis. In our test run the verifier caught 1 invented quote out of 22. The 70B models on Groq are much better, but still not perfect.
- **The quote verifier checks that the words exist, not that the meaning is right.** A real quote can still be taken out of context or given the wrong stance. That's why every card needs human review.
- **Notes are not transcripts.** If the founder's notes paraphrase the customer, "verified" means "matches your notes", not "the customer said exactly this".
- **Speaker detection is simple.** Lines starting with `Q:`, `Interviewer:`, `Me:` or `Founder:` count as the founder speaking. Other formats may mix up speakers.
- **Long interviews** are cut at 12,000 characters each.
- **Text only, English-first.** Prompts are in English. Other languages work on larger models but were not tested systematically.
- **Offline mode is not AI.** It's keyword matching for trying the interface. It's clearly labelled and its "leaning" is just a count.

## Bias

- **Confirmation bias (the founder's):** this is the main risk the design targets. The agent treats contradicting evidence as the most valuable kind, always shows "evidence against" next to "evidence for", plays devil's advocate, flags leading questions, and warns about small samples.
- **Sampling bias:** the agent can only see who was interviewed. If all interviewees are friends or one segment, the synthesis inherits that. "Blind spots" prompts the founder to check, but the agent cannot know who is missing.
- **Model bias:** LLMs may over-weight vivid, emotional quotes and under-weight dry or hedged answers. They may also read non-native English or cultural understatement less accurately (for example, "it's a bit annoying" from some speakers may mean a serious problem). The severity score is a rough signal, and the founder can change it.
- **Sycophancy:** models tend to agree with the hypothesis they are given. We counter this with explicit prompt rules, the devil's-advocate section and code-side checks, but it isn't fully eliminated.

## Failure cases and how they're handled

| Failure | Handling |
|---|---|
| Model invents a quote | Marked "⚠ not found". Can't be approved without the founder confirming they checked. |
| Model quotes the founder's own question as evidence | Marked "⚠ these are YOUR words". |
| Model cites insight ids that don't exist | Removed by code and listed on the synthesis page. |
| Model claims a "strong" pattern from one interview | Strength recomputed from interview coverage. The model's original claim is shown next to it. |
| Model returns broken JSON | Lenient parser, then automatic retry. If it still fails, a clear error suggests a larger model. |
| Rate limit on the free tier (HTTP 429) | Automatic backoff and retry, up to 3 times. |
| No evidence found | Founder can add insights manually or go back. Synthesis stays locked. |
| Founder rubber-stamps everything | "Approve all verified" only approves verified quotes. Unverified ones still need individual review. The decision still needs a written rationale. We can make thoughtful review easy, but we can't force it. |
