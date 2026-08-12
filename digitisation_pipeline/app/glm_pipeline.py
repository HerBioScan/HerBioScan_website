import os
import cv2
import torch
import numpy as np
from PIL import Image

CONF_THRESH = 0.7
PROMPT_OCR = "Text Recognition:"


def normalize_image_for_detection(image_np, target_max_dim=2000):
    h, w = image_np.shape[:2]
    scale = target_max_dim / max(h, w)

    if scale >= 1:
        return image_np  # don't upscale

    new_w = int(w * scale)
    new_h = int(h * scale)

    return cv2.resize(image_np, (new_w, new_h), interpolation=cv2.INTER_AREA)


# START OF REGION DETECTION VIA YOLO (textbox class only, no line detection)
def detect_regions(text_model, image_np):
    results = text_model(image_np, imgsz=768)
    if results[0].boxes is None:
        return []

    boxes = results[0].boxes.xyxy.cpu().numpy()
    confs = results[0].boxes.conf.cpu().numpy()
    classes = results[0].boxes.cls.cpu().numpy()

    filtered_boxes = []
    for b, c, cls in zip(boxes, confs, classes):
        if c < CONF_THRESH:
            continue
        if cls != 0:  # textbox class
            continue
        filtered_boxes.append(b.astype(int))

    return filtered_boxes


def sort_boxes_reading_order(boxes):
    return sorted(boxes, key=lambda b: (b[1], b[0]))


# CONCAT (VERTICAL, NO GAP)
# Zero-gap concat: GLM treats white space between crops as end-of-document,
# so we stack crops flush against each other with no padding.
def concat_regions_vertical(boxes, image_np):
    boxes = sort_boxes_reading_order(boxes)
    crops = [image_np[y1:y2, x1:x2] for (x1, y1, x2, y2) in boxes]

    if len(crops) == 0:
        return Image.fromarray(image_np)

    max_w = max(c.shape[1] for c in crops)

    resized = []
    for c in crops:
        h, w = c.shape[:2]
        scale = max_w / w
        new_h = int(h * scale)
        resized.append(cv2.resize(c, (max_w, new_h)))

    concat = np.vstack(resized)
    return Image.fromarray(concat)


# ===== GLM-OCR =====
def ocr_glm(glm_processor, glm_model, image_path, prompt):
    messages = [
        {
            "role": "user",
            "content": [
                {"type": "image", "url": image_path},
                {"type": "text", "text": prompt},
            ],
        }
    ]

    inputs = glm_processor.apply_chat_template(
        messages,
        tokenize=True,
        add_generation_prompt=True,
        return_dict=True,
        return_tensors="pt",
    ).to(glm_model.device)

    inputs.pop("token_type_ids", None)

    with torch.inference_mode():
        generated_ids = glm_model.generate(
            **inputs,
            max_new_tokens=1024,
            repetition_penalty=1.3,
            no_repeat_ngram_size=10,
        )

    output = glm_processor.decode(
        generated_ids[0][inputs["input_ids"].shape[1]:],
        skip_special_tokens=True,
    )

    del inputs
    del generated_ids
    torch.cuda.empty_cache()

    return output.strip()


# ===== PROCESS IMAGE =====
def process_image(
    text_model,
    glm_processor,
    glm_model,
    image_np,
    run_dir,
    device,
    filename=None,
):
    image_np = normalize_image_for_detection(image_np)
    regions = detect_regions(text_model, image_np)

    concat_img = concat_regions_vertical(regions, image_np)

    # ===== SAFE filename handling =====
    if filename:
        img_name = os.path.splitext(os.path.basename(filename))[0]
    else:
        img_name = "unknown_image"

    img_output_dir = os.path.join(run_dir, img_name)
    os.makedirs(img_output_dir, exist_ok=True)

    concat_path = os.path.join(img_output_dir, "concat.jpg")
    concat_img.save(concat_path)

    try:
        glm_full_output = ocr_glm(glm_processor, glm_model, concat_path, PROMPT_OCR)
    except Exception as e:
        print("GLM failed:", e)
        raise RuntimeError(f"GLM inference failed: {e}") from e

    # GLM-OCR returns plain text for the "Text Recognition:" prompt.
    text = "\n".join(
        line for line in glm_full_output.splitlines() if line.strip()
    ).strip()

    out_txt = os.path.join(img_output_dir, "glm_output.txt")
    with open(out_txt, "w", encoding="utf-8") as f:
        f.write(text)

    return text
