"""Cut the raw recording to the narration, add title/end cards, labels and burned-in captions.
Usage: python video/edit.py "<model label shown on screen>"
Output: video/InterviewLens-demo.mp4
"""
import json, re, subprocess, sys, pathlib
from playwright.sync_api import sync_playwright
from _browser import chromium_path

ROOT = pathlib.Path(__file__).parent
B = ROOT / "build"
MODEL_LABEL = sys.argv[1] if len(sys.argv) > 1 else "DeepSeek-R1 7B (open-weight) via Ollama, local"
REPO = "github.com/Abhijith12371/Interview-Lens"
narr = {m["name"]: m for m in json.loads((B / "narration.json").read_text(encoding="utf8"))}
meta = json.loads((B / "marks.json").read_text(encoding="utf8"))
marks = meta["marks"]
FONT = "C\\:/Windows/Fonts/segoeuib.ttf"
FPS = 30
WAITS = {"extract": meta["extract_secs"], "synthwait": meta["synth_secs"]}
CHIPS = {"review": "HUMAN CHECKPOINT 1  -  review the evidence", "actions": "HUMAN CHECKPOINT 1  -  review the evidence",
         "decision": "HUMAN CHECKPOINT 2  -  the founder decides"}
ORDER = ["input", "extract", "review", "actions", "synthwait", "synthesis", "decision", "report"]


def run(cmd):
    r = subprocess.run(cmd, capture_output=True, text=True)
    if r.returncode:
        print(r.stderr[-2500:]); raise SystemExit("ffmpeg failed")


def dt(text):
    return text.replace("\\", "\\\\").replace("'", "").replace(":", "\\:").replace(",", "\\,")


def mmss(s):
    s = int(round(s)); return f"{s // 60}:{s % 60:02d}"


def card_png(name, html):
    path = B / f"{name}.png"
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path=chromium_path()); pg = b.new_page(viewport={"width": 1920, "height": 1080})
        pg.set_content(f"""<html><body style="margin:0;width:1920px;height:1080px;display:flex;flex-direction:column;justify-content:center;
          align-items:center;background:radial-gradient(circle at 30% 20%,#ffffff,#f1efe8);font-family:'Segoe UI',sans-serif;color:#1d1d1f;text-align:center">{html}</body></html>""")
        pg.screenshot(path=str(path)); b.close()
    return path


def still_segment(i, png, audio, dur):
    out = B / f"seg_{i:02d}.mp4"
    a = ["-i", str(audio)] if audio else ["-f", "lavfi", "-t", str(dur), "-i", "anullsrc=r=48000:cl=stereo"]
    run(["ffmpeg", "-y", "-loop", "1", "-framerate", str(FPS), "-t", str(dur), "-i", str(png), *a, "-filter_complex",
         f"[0:v]scale=2112:1188,zoompan=z='1+0.00035*on':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=1:s=1920x1080:fps={FPS},"
         f"fade=t=in:st=0:d=0.6,fade=t=out:st={dur - 0.6}:d=0.6,format=yuv420p[v];[1:a]apad,atrim=duration={dur},asetpts=PTS-STARTPTS[a]",
         "-map", "[v]", "-map", "[a]", "-t", str(dur), "-c:v", "libx264", "-crf", "18", "-preset", "medium", "-r", str(FPS),
         "-c:a", "aac", "-ar", "48000", "-ac", "2", str(out)])
    return out


def rec_segment(i, name, start, end, dur):
    out = B / f"seg_{i:02d}.mp4"
    seg = end - start
    if name in WAITS:
        k = (dur - 0.2) / seg
    else:
        ratio = dur / seg
        k = ratio if 0.8 <= ratio <= 1.25 else (1.0 if ratio > 1.25 else max(ratio, 0.6))
    draw = []
    if name in WAITS:
        speed = seg / (dur - 0.2)
        draw.append(f"drawtext=fontfile='{FONT}':text='{dt(f'>> Sped up x{speed:.0f}  -  real model time {mmss(WAITS[name])} on a laptop')}':"
                    f"x=(w-tw)/2:y=26:fontsize=30:fontcolor=white:box=1:boxcolor=0x2f5beaE6:boxborderw=16")
    if name in CHIPS:
        draw.append(f"drawtext=fontfile='{FONT}':text='{CHIPS[name]}':x=(w-tw)/2:y=26:fontsize=30:fontcolor=0x5a3d00:box=1:boxcolor=0xffe7a8F0:boxborderw=16")
    if name == "input":
        draw.append(f"drawtext=fontfile='{FONT}':text='{dt('Model: ' + MODEL_LABEL + '  -  free, no API key')}':x=40:y=h-th-150:fontsize=28:"
                    f"fontcolor=white:box=1:boxcolor=0x1f8a4cE6:boxborderw=14:enable='gte(t,6)'")
    vf = (f"setpts=PTS-STARTPTS,setpts=PTS*{k:.5f},fps={FPS},scale=1920:1080:flags=lanczos,tpad=stop_mode=clone:stop_duration=8,"
          f"trim=duration={dur},setpts=PTS-STARTPTS" + "".join("," + d for d in draw) + ",format=yuv420p")
    run(["ffmpeg", "-y", "-ss", f"{start:.2f}", "-to", f"{end:.2f}", "-i", str(B / "raw.webm"), "-i", narr[name]["audio"],
         "-filter_complex", f"[0:v]{vf}[v];[1:a]adelay=150|150,apad,atrim=duration={dur},asetpts=PTS-STARTPTS[a]",
         "-map", "[v]", "-map", "[a]", "-t", str(dur), "-c:v", "libx264", "-crf", "18", "-preset", "medium", "-r", str(FPS),
         "-c:a", "aac", "-ar", "48000", "-ac", "2", str(out)])
    return out


def chunks(text):
    parts = re.split(r"(?<=[.?!:])\s+", text.strip())
    out = []
    for p in parts:
        while len(p) > 84:
            cut = p.rfind(",", 0, 84)
            cut = cut if cut > 30 else p.rfind(" ", 0, 80)
            out.append(p[:cut + 1].strip()); p = p[cut + 1:].strip()
        if p: out.append(p)
    return out


def srt_time(t):
    ms = int(round(t * 1000)); h, ms = divmod(ms, 3600000); m, ms = divmod(ms, 60000); s, ms = divmod(ms, 1000)
    return f"{h:02d}:{m:02d}:{s:02d},{ms:03d}"


def main():
    segs, srt, t = [], [], 0.0
    TITLE_DUR = narr["title"]["duration"] + 1.0
    title = card_png("title", """
      <div style="font-size:30px;color:#2f5bea;font-weight:700;letter-spacing:2px">AI AGENTS FOR FOUNDERS CHALLENGE 2026</div>
      <div style="font-size:120px;font-weight:800;margin:10px 0">&#9678; InterviewLens</div>
      <div style="font-size:44px;color:#333">Customer-discovery agent: the AI does the reading, the founder does the thinking</div>
      <div style="margin-top:50px;display:flex;gap:24px;font-size:30px">
        <span style="background:#e5f6ec;color:#1f6b3e;padding:12px 26px;border-radius:40px">Free, open-weight models</span>
        <span style="background:#fff2d9;color:#8a5a0b;padding:12px 26px;border-radius:40px">2 human checkpoints</span>
        <span style="background:#eef2fe;color:#2f5bea;padding:12px 26px;border-radius:40px">Every quote verified by code</span></div>""")
    segs.append(still_segment(0, title, narr["title"]["audio"], TITLE_DUR)); timeline = [("title", 0.0)]
    t = TITLE_DUR
    names = ORDER + ["end"]
    for i, name in enumerate(ORDER, start=1):
        dur = narr[name]["duration"] + (0.9 if name not in WAITS else 0.6)
        timeline.append((name, t))
        segs.append(rec_segment(i, name, marks[name], marks[names[i]], dur))
        t += dur
    END_DUR = 5.0
    end = card_png("end", f"""
      <div style="font-size:90px;font-weight:800">&#9678; InterviewLens</div>
      <div style="font-size:42px;color:#333;margin-top:10px">Try it free: <b style="color:#2f5bea">{REPO}</b></div>
      <div style="font-size:30px;color:#666;margin-top:36px">node server.js &nbsp;&middot;&nbsp; Groq free tier or DeepSeek-R1 / Llama locally via Ollama &nbsp;&middot;&nbsp; no paid AI</div>
      <div style="font-size:26px;color:#888;margin-top:60px">Sample interviews are synthetic. Voice-over: Microsoft Edge neural TTS. Built with help from Claude Code (declared).</div>""")
    segs.append(still_segment(len(segs), end, None, END_DUR))
    total = t + END_DUR

    # captions
    n = 1
    for name, start in timeline:
        text, dur = narr[name]["text"], narr[name]["duration"]
        cs = chunks(text); total_chars = sum(len(c) for c in cs); cur = start + 0.15
        for c in cs:
            d = dur * len(c) / total_chars
            srt.append(f"{n}\n{srt_time(cur)} --> {srt_time(cur + d - 0.05)}\n{c}\n"); n += 1; cur += d
    (B / "captions.srt").write_text("\n".join(srt), encoding="utf8")

    lst = B / "concat.txt"
    lst.write_text("".join(f"file '{s.name}'\n" for s in segs), encoding="utf8")
    run(["ffmpeg", "-y", "-f", "concat", "-safe", "0", "-i", str(lst), "-c", "copy", str(B / "joined.mp4")])
    style = "FontName=Segoe UI,FontSize=18,PrimaryColour=&H00FFFFFF,BackColour=&H99000000,BorderStyle=4,Outline=0,Shadow=0,MarginV=18,Bold=1"
    out = ROOT / "InterviewLens-demo.mp4"
    r = subprocess.run(["ffmpeg", "-y", "-i", "joined.mp4", "-vf", f"subtitles=captions.srt:force_style='{style}'", "-c:v", "libx264",
                        "-crf", "19", "-preset", "medium", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "160k", "-movflags", "+faststart",
                        str(out.resolve())], cwd=str(B), capture_output=True, text=True)
    if r.returncode: print(r.stderr[-2500:]); raise SystemExit("caption burn failed")
    print(f"done: {out}  ({total:.1f}s)")


if __name__ == "__main__":
    main()
