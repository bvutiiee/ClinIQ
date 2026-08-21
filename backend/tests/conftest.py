"""Autoload backend/.env before pytest collection so @pytest.mark.skipif
decorators reading AUTH_REQUIRED / MONGO_URL / etc. see the same values the
running backend does — regardless of how pytest is invoked.
"""
import os
from pathlib import Path

try:
    from dotenv import load_dotenv
    load_dotenv(Path(__file__).resolve().parent.parent / ".env", override=False)
except ImportError:
    # python-dotenv isn't a hard test dep — fall back to whatever the shell already exported.
    pass

# Sanity: make it explicit for the reader.
_ = os.environ.get("AUTH_REQUIRED")
