"""Generate the voice-over (one MP3 per scene) with edge-tts and record durations.
Usage: python video/narration.py "<spoken model name>"
The voice-over is a BUILD tool for the video only (Microsoft Edge neural TTS); it is not part of the agent.
"""
import asyncio, json, subprocess, sys, pathlib

OUT = pathlib.Path(__file__).parent / "build"
OUT.mkdir(exist_ok=True)
MODEL = sys.argv[1] if len(sys.argv) > 1 else "DeepSeek R1"
VOICE = "en-US-AndrewNeural"

SCENES = [
    ("title", "After five customer interviews, a founder faces two hours of tedious synthesis, and a strong temptation to remember only the quotes that agree with them. This is InterviewLens: an AI agent that does the reading, so the founder can do the thinking."),
    ("input", f"Here's the hypothesis: freelance designers lose hours chasing late payments, and would pay about nine euros a month for automated reminders. I load five interview notes. The agent runs on {MODEL}, an open-weight model, right here on this laptop through Ollama. It's free, and needs no account. Before anything is sent to the model, emails and phone numbers are redacted in the browser."),
    ("extract", "One model call per interview. This part is sped up: on a laptop, it takes a couple of minutes."),
    ("review", "Human checkpoint one. Every insight comes with a verbatim quote, and code, not the AI, checks each quote word for word against what the interviewee actually said. At the top, the agent flags my own leading question. Answers to it are weak evidence."),
    ("actions", "I can see any quote in its original context. If a quote can't be verified, I can't approve it until I confirm I checked it myself. I reject what's irrelevant, correct what's misclassified, and add my own notes. Nothing moves forward until every card is reviewed."),
    ("synthwait", "Now the synthesis, using only the evidence I approved. Also sped up."),
    ("synthesis", "The facts at the top are computed by code, not by the model. Theme strength depends on how many different interviews back it, and any citation the model invents is removed. The agent gives a leaning, not a verdict, with evidence for and against, a devil's advocate, and next questions about past behaviour."),
    ("decision", "Human checkpoint two. I decide. The evidence says forgetting to invoice hurts more than late payment, so I pivot, and I have to write down why before I can export. The report records whether I agreed with the agent, or overrode it."),
    ("report", "Every claim in the report traces back to a quote. Roughly fifteen minutes of work instead of two and a half hours, on free, open-weight models. InterviewLens. The AI does the reading. The founder does the thinking."),
]

async def main():
    import edge_tts
    meta = []
    for name, text in SCENES:
        mp3 = OUT / f"vo_{name}.mp3"
        await edge_tts.Communicate(text, VOICE, rate="+4%").save(str(mp3))
        dur = float(subprocess.check_output(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(mp3)]).decode().strip())
        meta.append({"name": name, "text": text, "audio": str(mp3), "duration": dur})
        print(f"{name:10s} {dur:5.1f}s")
    (OUT / "narration.json").write_text(json.dumps(meta, indent=1), encoding="utf8")
    print(f"total voice: {sum(m['duration'] for m in meta):.1f}s")

asyncio.run(main())
