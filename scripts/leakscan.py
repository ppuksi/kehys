#!/usr/bin/env python3
"""Check a repository for things that should not be public: secrets, personal identifiers,
private addresses, and the author metadata on every commit.

An author email is public the moment a repository is pushed, and a diff can reveal a string
that the current file no longer contains, so this reads the working tree *and* every commit.

An optional local word list (`KEHYS_LEAKWORDS`, else `~/.config/kehys/leakwords.txt`, with
one case-sensitive regex per line) catches workspace vocabulary that is not a secret but does
not belong in a public repo either: internal names, roles, scratch paths. The list is
deliberately not in the repository; the words are the leak.

    python3 scripts/leakscan.py [repo]

Exit code 0 means clean, 1 means it found something.
"""
import os
import re
import subprocess
import sys
from pathlib import Path

REPO = sys.argv[1] if len(sys.argv) > 1 else str(Path(__file__).resolve().parent.parent)

SECRETS = [
    (r"ghp_[A-Za-z0-9]{20,}", "GitHub classic token"),
    (r"github_pat_[A-Za-z0-9_]{20,}", "GitHub fine-grained token"),
    (r"gh[oursu]_[A-Za-z0-9]{20,}", "GitHub token"),
    (r"sk-[A-Za-z0-9]{20,}", "OpenAI-style key"),
    (r"sk-ant-[A-Za-z0-9_-]{20,}", "Anthropic key"),
    (r"AKIA[0-9A-Z]{16}", "AWS access key"),
    (r"AIza[0-9A-Za-z_-]{35}", "Google API key"),
    (r"xox[baprs]-[A-Za-z0-9-]{10,}", "Slack token"),
    (r"-----BEGIN [A-Z ]*PRIVATE KEY-----", "private key block"),
    (r"(?i)\b(api[_-]?key|secret|password|passwd|token)\b\s*[:=]\s*['\"][^'\"]{8,}['\"]",
     "inline credential"),
    (r"(?i)bearer\s+[A-Za-z0-9._-]{20,}", "bearer token"),
]

PRIVATE = [
    (r"/home/[a-z][a-z0-9_-]*", "home directory"),
    (r"/mnt/[a-z0-9]", "mounted volume"),
    (r"/media/[a-z0-9]", "media mount"),
    (r"[A-Z]:\\\\?Users", "Windows user path"),
    (r"(?i)\b[\w.+-]+@[\w-]+\.[a-z]{2,}\b", "email address"),
    (r"\b(?:10|172\.(?:1[6-9]|2\d|3[01])|192\.168)\.\d{1,3}\.\d{1,3}\b", "private IP"),
    (r"(?i)ssh [a-z0-9_-]+@|ssh-rsa\s+AAAA", "ssh details"),
]

WORDS = Path(os.environ.get("KEHYS_LEAKWORDS")
             or os.path.join(os.environ.get("XDG_CONFIG_HOME") or str(Path.home() / ".config"),
                             "kehys", "leakwords.txt"))


def local_words() -> list:
    try:
        lines = WORDS.read_text(encoding="utf-8").splitlines()
    except OSError:
        return []
    out = []
    for line in lines:
        line = line.strip()
        if not line or line.startswith("#"):
            continue
        try:
            out.append((re.compile(line), "word list"))
        except re.error:
            continue
    return out


COMPILED = [(re.compile(p), label) for p, label in SECRETS + PRIVATE]


def git(*args: str) -> str:
    return subprocess.run(["git", *args], cwd=REPO, capture_output=True, text=True).stdout


def scan(text: str, where: str, found: list, compiled: list) -> None:
    for pattern, label in compiled:
        for match in pattern.finditer(text):
            line = text.count("\n", 0, match.start()) + 1
            found.append((label, where, line, match.group(0)[:60].replace("\n", " ")))


def main() -> int:
    found: list = []
    compiled = COMPILED + local_words()

    for name in git("ls-files").split():
        try:
            text = Path(REPO, name).read_text(encoding="utf-8", errors="replace")
        except OSError:
            continue
        scan(text, f"tree:{name}", found, compiled)

    for rev in git("rev-list", "--all").split():
        scan(git("show", "--format=", rev), f"history:{rev[:8]}", found, compiled)

    for line in git("log", "--all", "--format=%H\t%an\t%ae\t%cn\t%ce").splitlines():
        parts = (line.split("\t") + [""] * 5)[:5]
        sha, author, a_mail, committer, c_mail = parts
        for who, mail in (("author", a_mail), ("committer", c_mail)):
            if mail and not mail.endswith("users.noreply.github.com"):
                found.append((f"{who} email", f"meta:{sha[:8]}", 0, mail))
        if re.search(r"(?i)\bpasi\b", author or ""):
            found.append(("author name", f"meta:{sha[:8]}", 0, author))

    unique, seen = [], set()
    for item in found:
        key = (item[0], item[3])
        if key not in seen:
            seen.add(key)
            unique.append(item)

    if not unique:
        print("CLEAN  nothing to hide: no secrets, no personal identifiers, no private addresses"
              + (", nothing on the local word list" if local_words() else ""))
        return 0
    print(f"{len(unique)} distinct findings:")
    for label, where, line, snippet in unique:
        print(f"  {label:32} {where}:{line}  {snippet!r}")
    return 1


if __name__ == "__main__":
    raise SystemExit(main())
