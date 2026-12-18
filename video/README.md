# Demo video pipeline

The 3-minute demo is produced from a **real run** of InterviewLens. Nothing on screen is mocked.

| Step | Script | What it does |
|---|---|---|
| 1 | `python video/narration.py "Meta's Llama 3.2"` | Voice-over per scene with free Microsoft Edge neural TTS (`pip install edge-tts`) |
| 2 | `python video/record.py http://localhost:3001` | Drives the app in Chromium (Playwright), records the screen, logs scene timings |
| 3 | `python video/edit.py "Llama 3.2 3B (open-weight) via Ollama, local"` | Cuts scenes to the narration, speeds up model waiting time (labelled on screen with the real time), adds title/end cards and captions → `video/InterviewLens-demo.mp4` |

Start the server with a free model first, e.g. `LLM_PROVIDER=ollama LLM_MODEL=llama3.2 PORT=3001 node server.js`.
Requires Python 3, `playwright`, `edge-tts` and ffmpeg.
