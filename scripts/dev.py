"""Start the local API and Next together, shutting both down on exit."""

import os
import signal
import subprocess
import sys
import time
from pathlib import Path
from urllib.error import URLError
from urllib.request import urlopen

ROOT = Path(__file__).resolve().parents[1]
API = "http://127.0.0.1:8000"


def ready() -> bool:
    try:
        with urlopen(API + "/health", timeout=1) as response:
            return response.status == 200
    except URLError:
        return False


def run() -> None:
    children = []
    try:
        if ready():
            sys.exit("Port 8000 already has an API. Stop it before starting the demo.")
        api = subprocess.Popen(
            [
                sys.executable,
                "-m",
                "uvicorn",
                "app.main:app",
                "--host",
                "127.0.0.1",
                "--port",
                "8000",
            ],
            cwd=ROOT / "backend",
        )
        children.append(api)
        print(
            "Preparing the inbox. A new live model can take several minutes.",
            flush=True,
        )
        while not ready():
            if api.poll() is not None:
                sys.exit("API startup failed.")
            time.sleep(0.35)
        env = {**os.environ, "NEXT_PUBLIC_API_URL": API}
        for key in ("GEMINI_API_KEY", "OPENAI_API_KEY", "DATABASE_URL"):
            env.pop(key, None)
        web = subprocess.Popen(
            [
                "node",
                "node_modules/next/dist/bin/next",
                "dev",
                "-H",
                "127.0.0.1",
                "-p",
                "3000",
            ],
            env=env,
            cwd=ROOT / "frontend",
        )
        children.append(web)
        while all(child.poll() is None for child in children):
            time.sleep(0.5)
        sys.exit(
            next(child.returncode for child in children if child.returncode is not None)
        )
    except KeyboardInterrupt:
        pass
    finally:
        for child in reversed(children):
            if child.poll() is None:
                child.terminate()
                try:
                    child.wait(timeout=8)
                except subprocess.TimeoutExpired:
                    child.kill()
                    child.wait()


if __name__ == "__main__":
    signal.signal(signal.SIGTERM, lambda *_: sys.exit(0))
    run()
