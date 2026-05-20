import os
import torch
import numpy as np
from PIL import Image
from transformers import AutoProcessor, Qwen2_5_VLForConditionalGeneration
import time
import datetime
import cv2
from ultralytics import YOLO
import os



CONF_THRESH=0.7
PROMPT="""
STEP 1:
Extract ALL visible text from the document in correct reading order.

Return it as a JSON array of strings.

Example:
["Dipterocarpus alatus", "Malaysia", "Collected by Dr. X"]

IMPORTANT:
- Each element must be a SINGLE line of text
- Do NOT merge lines
- Do NOT split words incorrectly
- Do NOT correct OCR errors
- Preserve original text exactly as seen
- Keep order top-to-bottom

STEP 2:
From the extracted text, identify and validate the following fields:
- species
- genus
- family
- country
- region
- locality
- elevation
- coordinates
- institution
- collector
- collection_date

For EACH field:
1. Extract the value from the document
2. Check if it appears clearly
3. Determine if the label type is correct
4. Detect OCR mistakes
5. Suggest corrections ONLY if necessary

IMPORTANT RULES:
- Do NOT invent information
- If missing, set empty string and correct=false
- Do NOT swap fields unless clearly incorrect
- Coordinates must contain degrees (°)
- Elevation must contain "m" or "meters"
- Species must follow botanical binomial format

Return JSON ONLY in this format:

{
  "raw_text": ["line1", "line2", "line3"],
  "field_validation": {
    "species": {"correct": true/false, "original": "", "suggestion": ""},
    "genus": {"correct": true/false, "original": "", "suggestion": ""},
    "family": {"correct": true/false, "original": "", "suggestion": ""},
    "country": {"correct": true/false, "original": "", "suggestion": ""},
    "region": {"correct": true/false, "original": "", "suggestion": ""},
    "locality": {"correct": true/false, "original": "", "suggestion": ""},
    "elevation": {"correct": true/false, "original": "", "suggestion": ""},
    "coordinates": {"correct": true/false, "original": "", "suggestion": ""},
    "institution": {"correct": true/false, "original": "", "suggestion": ""},
    "collector": {"correct": true/false, "original": "", "suggestion": ""},
    "collection_date": {"correct": true/false, "original": "", "suggestion": ""}
  },
  "confidence": 0-1
}
"""

def normalize_image_for_detection(image_np, target_max_dim=2000):
    h, w = image_np.shape[:2]
    scale = target_max_dim / max(h, w)

    if scale >= 1:
        return image_np  # don't upscale

    new_w = int(w * scale)
    new_h = int(h * scale)

    return cv2.resize(image_np, (new_w, new_h), interpolation=cv2.INTER_AREA)

def upscale_crop_safe(crop, min_height=80):
    h, w = crop.shape[:2]

    if h >= min_height:
        return crop  # don't shrink!

    scale = min_height / h
    new_w = int(w * scale)
    new_h = int(h * scale)

    return cv2.resize(crop, (new_w, new_h), interpolation=cv2.INTER_CUBIC)

def standardize_canvas_safe(crop, target_w=512, target_h=256):
    h, w = crop.shape[:2]

    # resize if too big
    scale = min(target_w / w, target_h / h, 1.0)
    new_w, new_h = int(w * scale), int(h * scale)
    crop = cv2.resize(crop, (new_w, new_h), interpolation=cv2.INTER_AREA)

    canvas = np.ones((target_h, target_w, 3), dtype=np.uint8) * 255

    y_offset = (target_h - new_h) // 2
    x_offset = (target_w - new_w) // 2

    canvas[y_offset:y_offset+new_h, x_offset:x_offset+new_w] = crop

    return canvas

# END OF INPUT PREPROCESSING

def pad_crop_white(crop_np, pad=10):
    h, w = crop_np.shape[:2]
    canvas = np.ones((h + 2*pad, w + 2*pad, 3), dtype=np.uint8) * 255
    canvas[pad:pad+h, pad:pad+w] = crop_np
    return canvas


# CONCATENATE ALL REGIONS DETECTED
def concat_regions(regions, image_np, pad=0):
    """
    Concatenate detected regions into one image for VLM.
    Adds optional padding around each crop.
    
    Args:
        regions: list of (x1,y1,x2,y2) boxes
        image_np: original image as numpy array
        pad: number of pixels to pad each box
    """
    # sort top-to-bottom, left-to-right
    regions = sorted(regions, key=lambda b: (b[1], b[0]))

    region_imgs = []

    img_h, img_w = image_np.shape[:2]

    for (x1, y1, x2, y2) in regions:
        # apply padding, keep inside image bounds
        x1_pad = max(0, x1 - pad)
        y1_pad = max(0, y1 - pad)
        x2_pad = min(img_w, x2 + pad)
        y2_pad = min(img_h, y2 + pad)

        crop = image_np[y1_pad:y2_pad, x1_pad:x2_pad]

        if crop.shape[0] < 30 or crop.shape[1] < 30:
            continue

        # 🔥 FIXED PIPELINE
        crop = upscale_crop_safe(crop, min_height=80)
        crop = pad_crop_white(crop, pad=10)
        # crop = standardize_canvas_safe(crop, 512, 256)  # optional

        region_imgs.append(Image.fromarray(crop))

    # if no boxes, fallback to full image
    if len(region_imgs) == 0:
        return Image.fromarray(image_np)

    # compute final canvas size
    max_width = max(img.width for img in region_imgs)
    total_height = sum(img.height for img in region_imgs)

    canvas = Image.new("RGB", (max_width, total_height), (255, 255, 255))

    y_offset = 0
    for img in region_imgs:
        canvas.paste(img, (0, y_offset))
        y_offset += img.height + 10  # spacing between regions

    # resize for Qwen stability
    canvas.thumbnail((512, 768))

    return canvas

# END OF CONCATENATE

# START OF REGION DETECTION VIA YOLO
def detect_regions(text_model, image_np):
    results = text_model(image_np, imgsz=768)
    if results[0].boxes is None:
        return []

    boxes = results[0].boxes.xyxy.cpu().numpy()
    confs = results[0].boxes.conf.cpu().numpy()
    classes = results[0].boxes.cls.cpu().numpy()  # numeric class IDs

    filtered_boxes = []
    for b, c, cls in zip(boxes, confs, classes):
        if c < CONF_THRESH:
            continue
        if cls != 0:  # replace TEXT_CLASS_ID with your textbox class ID
            continue
        filtered_boxes.append(b.astype(int))

    return filtered_boxes

# 
def ocr_qwen(qwen_processor, qwen_model, device, image):
    messages = [{
        "role": "user",
        "content": [
            {"type": "image"},
            {"type": "text", "text": PROMPT}
        ]
    }]

    text_prompt = qwen_processor.apply_chat_template(
        messages,
        tokenize=False,
        add_generation_prompt=True
    )

    inputs = qwen_processor(
        text=[text_prompt],
        images=[image],
        return_tensors="pt"
    )

    inputs = {k: v.to(device) for k, v in inputs.items()}

    with torch.no_grad():
        generated_ids = qwen_model.generate(
            **inputs,
            max_new_tokens=1024,
            do_sample=False,
            use_cache=True
        )

    generated_ids = generated_ids[:, inputs["input_ids"].shape[1]:]

    output = qwen_processor.batch_decode(
        generated_ids,
        skip_special_tokens=True
    )[0]

    # cleanup
    del inputs
    del generated_ids
    torch.cuda.empty_cache()

    return output.strip()



# ===== CREATE RUN FOLDER ONCE =====
def create_run_dir(base_dir="runs"):
    timestamp = datetime.now().strftime("%Y-%m-%d_%H-%M-%S")
    run_dir = os.path.join(base_dir, f"run_{timestamp}")
    os.makedirs(run_dir, exist_ok=True)
    return run_dir


# ===== PROCESS IMAGE =====
def process_image(
    text_model,
    qwen_processor,
    qwen_model,
    image_np,
    run_dir,
    device,
    filename=None
):

    # image being inputted is already a numpy array
    image_np = normalize_image_for_detection(image_np)
    regions = detect_regions(text_model, image_np)

    concat_img = concat_regions(regions, image_np)

    try:
        text = ocr_qwen(qwen_processor, qwen_model, device, concat_img)
    except Exception as e:
        print("Qwen failed:", e)
        raise RuntimeError(f"Qwen inference failed: {e}") from e

    # ===== SAFE filename handling =====
    if filename:
        img_name = os.path.splitext(os.path.basename(filename))[0]
    else:
        img_name = "unknown_image"

    img_output_dir = os.path.join(run_dir, img_name)
    os.makedirs(img_output_dir, exist_ok=True)

    # save text
    out_txt = os.path.join(img_output_dir, "qwen_output.txt")
    with open(out_txt, "w", encoding="utf-8") as f:
        f.write(text)

    # save image
    concat_img.save(os.path.join(img_output_dir, "concat.jpg"))

    return text