# main.py #

from fastapi import FastAPI, UploadFile, File
from PIL import Image
import io
from .model_loader import load_everything, STAGE_A_THRESHOLD
from .inference import topk_species_predictions, generate_attention_heatmap, run_stage_a

app = FastAPI()

# Load everything
model, preprocess, class_text_features, unique_labels, meta_map, stage_a_model = load_everything()

@app.get("/health")
async def health():
    return {"status": "ok"}

@app.post("/predict")
async def predict(file: UploadFile = File(...)):
    contents = await file.read()
    image = Image.open(io.BytesIO(contents)).convert("RGB")

    # Stage 1: valid/invalid check
    if stage_a_model is not None:
        stage_a_result = run_stage_a(image, stage_a_model, threshold=STAGE_A_THRESHOLD)
        if not stage_a_result["is_valid"]:
            return {
                "stage_a": stage_a_result,
                "message": "Image classified as invalid. Species prediction skipped.",
            }
    else:
        stage_a_result = {"skipped": True, "reason": "Stage A model not loaded"}

    # Stage 2: species prediction via BioClip2
    predictions = topk_species_predictions(
        image,
        model,
        preprocess,
        class_text_features,
        unique_labels,
        meta_map
    )

    return {
        "stage_a": stage_a_result,
        "predictions": predictions,
    }

@app.post("/heatmap")
async def heatmap(file: UploadFile = File(...)):
    contents = await file.read()
    image = Image.open(io.BytesIO(contents)).convert("RGB")

    result = generate_attention_heatmap(
        image,
        model,
        preprocess,
        class_text_features
    )

    return {"heatmap": result}