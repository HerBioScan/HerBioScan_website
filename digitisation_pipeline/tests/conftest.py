import sys
import types
from pathlib import Path

APP_DIR = Path(__file__).resolve().parent.parent / "app"
sys.path.insert(0, str(APP_DIR))

# app.py imports the GPU model stack at module level; stub it so limit tests run anywhere.
for name, attrs in {
    "glm_pipeline": {"process_image": lambda *a, **k: ""},
    "models": {"load_glm": lambda: (None, None), "load_yolo": lambda: None},
    "multistage": {"Classifier": type("Classifier", (), {"run": lambda self, text: {}})},
    "config": {},
}.items():
    if name not in sys.modules:
        module = types.ModuleType(name)
        module.__dict__.update(attrs)
        sys.modules[name] = module
