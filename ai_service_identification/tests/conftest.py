import sys
import types
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

# app.main loads the BioCLIP model at import; stub the loaders so limit tests run without weights.
model_loader = types.ModuleType("app.model_loader")
model_loader.STAGE_A_THRESHOLD = 0.5
model_loader.load_everything = lambda: (object(), object(), object(), [], {}, None)
inference = types.ModuleType("app.inference")
inference.topk_species_predictions = lambda *a, **k: []
inference.generate_attention_heatmap = lambda *a, **k: "heatmap"
inference.run_stage_a = lambda *a, **k: {"is_valid": True}
sys.modules["app.model_loader"] = model_loader
sys.modules["app.inference"] = inference
