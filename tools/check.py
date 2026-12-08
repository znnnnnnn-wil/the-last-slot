"""Run the unchanged O4 checker against a fresh, isolated local service."""

import argparse
import json
import os
from pathlib import Path
import subprocess
import sys
import time
from urllib import error, request


ROOT = Path(__file__).resolve().parents[1]


def wait_for_server(url, process):
    for _ in range(60):
        if process.poll() is not None:
            raise RuntimeError("独立压测服务启动失败")
        try:
            with request.urlopen(url + "/api/health", timeout=0.5) as response:
                if response.status == 200:
                    return
        except (error.URLError, TimeoutError):
            time.sleep(0.15)
    raise RuntimeError("等待本地压测服务超时")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("checker", type=Path, help="Path to official checker.py")
    parser.add_argument("--port", default=8010, type=int)
    parser.add_argument("--report", type=Path, default=ROOT / "submission" / "checker_report.json")
    parser.add_argument("--audit-report", type=Path)
    args = parser.parse_args()
    url = f"http://127.0.0.1:{args.port}"
    checker = args.checker.resolve(strict=True)
    report = args.report.resolve()
    report.parent.mkdir(parents=True, exist_ok=True)
    work = ROOT / ".local" / "verification"
    work.mkdir(parents=True, exist_ok=True)
    env = {key: value for key, value in os.environ.items() if key not in {"O4_OPS_TOKEN", "O4_RESET_TOKEN"}}
    env["PYTHONIOENCODING"] = "utf-8"
    with (work / "checker-server.log").open("w", encoding="utf-8") as log:
        service = subprocess.Popen(
            ["node", "server.mjs", "--test", "--port", str(args.port)], cwd=ROOT, stdout=log, stderr=log, env=env
        )
        try:
            wait_for_server(url, service)
            config = work / "demo-min.json"
            with request.urlopen(url + "/api/ops/export", timeout=3) as response:
                config.write_text(json.dumps(json.load(response), ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
            command = [sys.executable, str(checker), "--base-url", url, "--team", "一衣两场队", "--config", str(config)]
            subprocess.run([*command, "--out", str(report)], cwd=ROOT, env=env, check=True)
            if args.audit_report:
                audit = args.audit_report.resolve()
                audit.parent.mkdir(parents=True, exist_ok=True)
                subprocess.run([*command, "--audit", "--strict", "--out", str(audit)], cwd=ROOT, env=env, check=True)
        finally:
            service.terminate()
            service.wait(timeout=5)


if __name__ == "__main__":
    main()
