import os

import cv2
import numpy as np
import torch
from PIL import Image

CONF_THRESH = 0.7
PROMPT_OCR = "Text Recognition:"


def normalize_image_for_detection(image_np, target_max_dim=2000):
    h, w = image_np.shape[:2]
    scale = target_max_dim / max(h, w)
    if scale >= 1:
        return image_np
    return cv2.resize(image_np, (int(w * scale), int(h * scale)), interpolation=cv2.INTER_AREA)


def detect_regions(text_model, image_np):
    results = text_model(image_np, imgsz=768)
    if results[0].boxes is None:
        return []
    boxes = results[0].boxes.xyxy.cpu().numpy()
    confs = results[0].boxes.conf.cpu().numpy()
    classes = results[0].boxes.cls.cpu().numpy()
    return [b.astype(int) for b, c, k in zip(boxes, confs, classes) if c >= CONF_THRESH and k == 0]


def sort_boxes_reading_order(boxes):
    return sorted(boxes, key=lambda b: (b[1], b[0]))


# GLM treats whitespace between crops as end-of-document, so crops are stacked flush.
def concat_regions_vertical(boxes, image_np):
    boxes = sort_boxes_reading_order(boxes)
    crops = [image_np[y1:y2, x1:x2] for (x1, y1, x2, y2) in boxes]
    if not crops:
        return Image.fromarray(image_np)
    max_w = max(c.shape[1] for c in crops)
    resized = [
        cv2.resize(c, (max_w, int(c.shape[0] * max_w / c.shape[1]))) for c in crops
    ]
    return Image.fromarray(np.vstack(resized))


def ocr_glm(glm_processor, glm_model, image_path, prompt):
    messages = [{
        "role": "user",
        "content": [{"type": "image", "url": image_path}, {"type": "text", "text": prompt}],
    }]
    inputs = glm_processor.apply_chat_template(
        messages, tokenize=True, add_generation_prompt=True, return_dict=True, return_tensors="pt"
    ).to(glm_model.device)
    inputs.pop("token_type_ids", None)

    with torch.inference_mode():
        generated = glm_model.generate(
            **inputs, max_new_tokens=1024, repetition_penalty=1.3, no_repeat_ngram_size=10
        )

    output = glm_processor.decode(
        generated[0][inputs["input_ids"].shape[1]:], skip_special_tokens=True
    )
    del inputs, generated
    torch.cuda.empty_cache()
    return output.strip()


def process_image(text_model, glm_processor, glm_model, image_np, run_dir, filename=None):
    image_np = normalize_image_for_detection(image_np)
    regions = detect_regions(text_model, image_np)
    concat_img = concat_regions_vertical(regions, image_np)

    name = os.path.splitext(os.path.basename(filename))[0] if filename else "unknown_image"
    out_dir = os.path.join(run_dir, name)
    os.makedirs(out_dir, exist_ok=True)
    concat_path = os.path.join(out_dir, "concat.jpg")
    concat_img.save(concat_path)

    raw = ocr_glm(glm_processor, glm_model, concat_path, PROMPT_OCR)
    text = "\n".join(line for line in raw.splitlines() if line.strip()).strip()

    with open(os.path.join(out_dir, "raw_ocr.txt"), "w", encoding="utf-8") as f:
        f.write(text)
    return text
