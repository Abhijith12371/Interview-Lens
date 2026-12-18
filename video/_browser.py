import os, glob
def chromium_path():
    """Use an already-installed Playwright Chromium if the bundled one for this Playwright version is missing."""
    base = os.path.expandvars(r"%LOCALAPPDATA%\ms-playwright")
    found = sorted(glob.glob(os.path.join(base, "chromium-*", "chrome-win64", "chrome.exe")))
    return found[-1] if found else None
