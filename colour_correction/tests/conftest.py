import sys
from pathlib import Path

# Make `app.main` importable when pytest runs from the repo root or the service folder.
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
