"""Print an scrypt hash of the site password for SITE_PASSWORD_HASH in .env.

    uv run python scripts/hash_password.py

Also prints a fresh SESSION_SECRET if you need one.
"""

from __future__ import annotations

import getpass
import secrets
import sys

from lucid_rag.app.auth import hash_password


def main() -> int:
    pw = getpass.getpass("Site password: ")
    if not pw:
        print("Empty password; nothing printed.", file=sys.stderr)
        return 1
    if getpass.getpass("Again: ") != pw:
        print("The two entries differ.", file=sys.stderr)
        return 1
    print(f"SITE_PASSWORD_HASH={hash_password(pw)}")
    print(f"SESSION_SECRET={secrets.token_urlsafe(32)}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
