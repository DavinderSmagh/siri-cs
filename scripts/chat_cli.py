"""Small terminal client for the local SupportVoice API."""

import json
import urllib.error
import urllib.request
import uuid


def main() -> None:
    session_id = str(uuid.uuid4())
    endpoint = "http://127.0.0.1:8000/chat"
    print("SupportVoice CLI. Type /quit to exit.")

    while True:
        try:
            message = input("You: ").strip()
        except (EOFError, KeyboardInterrupt):
            print()
            return

        if message.lower() in {"/quit", "/exit"}:
            return
        if not message:
            continue

        body = json.dumps({"session_id": session_id, "message": message}).encode("utf-8")
        request = urllib.request.Request(
            endpoint,
            data=body,
            headers={"Content-Type": "application/json"},
            method="POST",
        )
        try:
            with urllib.request.urlopen(request, timeout=60) as response:
                result = json.loads(response.read().decode("utf-8"))
            print(f"SupportVoice: {result['reply']}")
        except urllib.error.HTTPError as error:
            detail = error.read().decode("utf-8")
            print(f"Request failed ({error.code}): {detail}")
        except urllib.error.URLError as error:
            print(f"Could not reach SupportVoice: {error.reason}")


if __name__ == "__main__":
    main()
