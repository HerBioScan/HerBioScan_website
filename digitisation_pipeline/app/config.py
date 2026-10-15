import os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def _load_env() -> None:
    path = os.path.join(ROOT, ".env")
    if not os.path.exists(path):
        return
    with open(path, "r", encoding="utf-8") as f:
        for raw in f:
            line = raw.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            key, value = line.split("=", 1)
            value = value.strip()
            if len(value) >= 2 and value[0] == value[-1] and value[0] in "\"'":
                value = value[1:-1]
            os.environ.setdefault(key.strip(), value)


_load_env()


def path(name: str, default: str) -> str:
    value = os.getenv(name, "").strip() or default
    return value if os.path.isabs(value) else os.path.join(ROOT, value)


# Hugging Face cache dir only here - offline-mode flags stay in models.py:
# the sentence-transformers embedding model used by the categorization guide
# needs network/cache access, unlike the GLM model (loaded local_files_only=True).
HF_CACHE = path("HF_CACHE", "hf_cache")
os.environ.setdefault("HF_HOME", HF_CACHE)
os.environ.setdefault("TRANSFORMERS_CACHE", HF_CACHE)

GLM_MODEL_PATH = path("GLM_MODEL_PATH", "models/glm-ocr")
GLM_ADAPTER_PATH = os.getenv("GLM_ADAPTER_PATH", "").strip()
TEXT_MODEL_PATH = path("TEXT_MODEL_PATH", "weights/best_text_detection.pt")
GLM_DEVICE_MODE = os.getenv("GLM_DEVICE_MODE", "gpu").strip().lower()
GLM_GPU_INDEX = int(os.getenv("GLM_GPU_INDEX", "0"))

TAXONOMY_SOURCE = os.getenv("TAXONOMY_SOURCE", "postgres").strip().lower()
PG_DSN = os.getenv("PG_DSN", "")
TAXONOMY_CSV = path("TAXONOMY_CSV", "resources/taxonomy/wfo_names.csv")
FUZZY_GENUS_THRESHOLD = int(os.getenv("FUZZY_GENUS_THRESHOLD", "88"))
FUZZY_EPITHET_THRESHOLD = int(os.getenv("FUZZY_EPITHET_THRESHOLD", "80"))

LLM_URL = os.getenv("LLM_URL", "http://localhost:11434/api/generate")
LLM_MODEL = os.getenv("LLM_MODEL", "qwen2.5:7b-instruct")
LLM_TIMEOUT_SECONDS = int(os.getenv("LLM_TIMEOUT_SECONDS", "180"))

GUIDE_DIR = path("GUIDE_DIR", "resources/categorization_guide")
GUIDE_DB_DIR = path("GUIDE_DB_DIR", "app/categorization_guide_db")

FIELDS = [
    "species", "genus", "family", "vernacular_name", "country", "region", "locality",
    "elevation", "coordinates", "institution", "collector", "collection_date",
]
