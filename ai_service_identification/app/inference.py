# infrence.py #

import torch
import torch.nn.functional as F
import open_clip
from PIL import Image
from torchvision import transforms
import cv2
import numpy as np
import base64
from pytorch_grad_cam import GradCAMPlusPlus
from pytorch_grad_cam.utils.image import show_cam_on_image

# Stage A class order matches training: index 0 = invalid, index 1 = valid
_STAGE_A_CLASS_NAMES = ["invalid", "valid"]

_stage_a_preprocess = transforms.Compose([
    transforms.Resize(256),
    transforms.CenterCrop(224),
    transforms.ToTensor(),
    transforms.Normalize(mean=[0.485, 0.456, 0.406], std=[0.229, 0.224, 0.225]),
])


def run_stage_a(image: Image.Image, stage_a_model, threshold: float = 0.5):
    """
    Run Stage A valid/invalid classification.
    Returns a dict with is_valid, pred_label, p_valid, confidence.
    """
    device = next(stage_a_model.parameters()).device
    tensor = _stage_a_preprocess(image).unsqueeze(0).to(device)

    with torch.no_grad():
        logits = stage_a_model(tensor)
        if isinstance(logits, (list, tuple)):
            logits = logits[0]
        probs = F.softmax(logits, dim=1)[0]

    pred_idx = int(probs.argmax().item())
    p_valid = float(probs[1].item())  # index 1 is always "valid"

    return {
        "pred_label": _STAGE_A_CLASS_NAMES[pred_idx],
        "confidence": float(probs[pred_idx].item()),
        "p_valid": round(p_valid, 4),
        "threshold": threshold,
        "is_valid": p_valid >= threshold,
    }

# ---------------- CLASS TEXT EMBEDDINGS ---------------- #
@torch.no_grad()
def build_class_text_embeddings(model, class_names, device):
    model.eval()
    print("Building class text embeddings...")
    prompts = [f"a photo of a {name}" for name in class_names]
    text_tokens = open_clip.tokenize(prompts).to(device)
    text_features = model.encode_text(text_tokens)
    text_features = text_features / text_features.norm(dim=-1, keepdim=True)
    return text_features


def topk_species_predictions(image_path, model, preprocess, class_text_features, unique_labels, meta_map, k=5):
    model.eval()
    device = next(model.parameters()).device
    # 1. Load and preprocess
    # raw_img = Image.open(image_path).convert("RGB")
    raw_img = image_path
    processed = preprocess(raw_img)
    
    # Handle both OpenCLIP (Tensor) and HF (Dict) outputs
    if isinstance(processed, dict):
        input_tensor = processed['pixel_values'].to(device)
    else:
        input_tensor = processed.unsqueeze(0).to(device)
    class_text_features = class_text_features.to(device)
    # 2. Forward pass
    with torch.no_grad():
        # Encode image
        image_features = model.encode_image(input_tensor)
        
        # IMPORTANT: Normalize image features
        image_features /= image_features.norm(dim=-1, keepdim=True)
        
       
        logit_scale = model.logit_scale.exp()
        logits = (image_features @ class_text_features.T) * logit_scale
        
        # Convert to probabilities
        probs = logits.softmax(dim=-1)

    # 3. Extract Top-k
    topk_probs, topk_idxs = probs.topk(k, dim=-1)
    topk_probs = topk_probs[0].cpu().tolist()
    topk_idxs = topk_idxs[0].cpu().tolist()

    results = []
    for idx, conf in zip(topk_idxs, topk_probs):
        # label_name is likely your numeric 'train label' or index
        label_key = unique_labels[idx]
        
        # Fetch metadata using the key
        species_info = meta_map.get(label_key, {})
        
        results.append({
            "species": species_info.get('species', "Unknown Species"),
            "confidence": round(conf, 4),
            "Frequency_Bin": species_info.get('Frequency_Bin', 'Unknown'),
            "category": species_info.get('category', 'Unknown'),
            "class_index": species_info.get('class_id', None), #for sample images
        })

    return results


# def generate_attention_heatmap(image, model, preprocess, class_text_features):
#     """
#     Generates a Grad-CAM heatmap for the top-predicted class.
#     Returns a Base64 data URL.
#     """

#     model.eval()
#     device = next(model.parameters()).device

#     # 1. Preprocess image
#     if isinstance(image, Image.Image):
#         raw_img = image
#     else:
#         raw_img = Image.open(image).convert("RGB")
    
#     processed = preprocess(raw_img)
#     if isinstance(processed, dict):
#         input_tensor = processed['pixel_values'].unsqueeze(0).to(device)
#     else:
#         input_tensor = processed.unsqueeze(0).to(device)

#     # 2. Get top-1 prediction (zero-shot) — keep this separate
#     with torch.no_grad():
#         image_features = model.encode_image(input_tensor)
#         image_features = image_features / image_features.norm(dim=-1, keepdim=True)

#         text_features = class_text_features.to(device)
#         text_features = text_features / text_features.norm(dim=-1, keepdim=True)

#         logits = (image_features @ text_features.T) * model.logit_scale.exp()
#         probs = logits.softmax(dim=-1)
#         top1_idx = probs.argmax(dim=-1).item()

#     # 3. Prepare Grad-CAM (Block 8)
#     vision_model = model.visual
#     target_layers = [vision_model.transformer.resblocks[8].ln_1]

#     def reshape_transform(tensor, height=16, width=16):
#         result = tensor[:, 1:, :]
#         result = result.reshape(tensor.size(0), height, width, result.shape[2])
#         result = result.transpose(2, 3).transpose(1, 2)
#         return result

#     # Custom target for CLIP (KEY FIX)
#     class ClipOutputTarget:
#         def __init__(self, class_idx, text_features, model):
#             self.class_idx = class_idx
#             self.text_features = text_features
#             self.model = model

#         def __call__(self, model_output):
#             image_features = model_output
#             image_features = image_features / image_features.norm(dim=-1, keepdim=True)

#             text_features = self.text_features.to(image_features.device)
#             text_features = text_features / text_features.norm(dim=-1, keepdim=True)

#             logits = (image_features @ text_features.T) * self.model.logit_scale.exp()
#             if logits.dim() == 1:
#                 return logits[self.class_idx]
#             else:
#                 return logits[:, self.class_idx]

#     cam = GradCAMPlusPlus(
#         model=vision_model,
#         target_layers=target_layers,
#         reshape_transform=reshape_transform
#     )

#     targets = [ClipOutputTarget(top1_idx, class_text_features, model)]

#     # 4. Generate heatmap
#     grayscale_cam = cam(input_tensor=input_tensor, targets=targets)[0, :]

#     # 5. Resize and overlay
#     img_np = np.array(raw_img)
#     heatmap_resized = cv2.resize(grayscale_cam, (img_np.shape[1], img_np.shape[0]))

#     # Normalize for stability
#     heatmap_resized = (heatmap_resized - heatmap_resized.min()) / (
#         heatmap_resized.max() - heatmap_resized.min() + 1e-8
#     )

#     heatmap_colored = cv2.applyColorMap(
#         np.uint8(255 * heatmap_resized),
#         cv2.COLORMAP_JET
#     )
#     heatmap_colored = cv2.cvtColor(heatmap_colored, cv2.COLOR_BGR2RGB)

#     overlay = cv2.addWeighted(img_np, 0.6, heatmap_colored, 0.4, 0)

#     # 6. Encode to Base64
#     success, buffer = cv2.imencode(".png", overlay)
#     if not success:
#         raise ValueError("Failed to encode heatmap image")

#     heatmap_base64 = base64.b64encode(buffer).decode("utf-8")
#     return f"data:image/png;base64,{heatmap_base64}"


# Custom CLIP target
class ClipOutputTarget:
    def __init__(self, text_features, class_idx):
        self.text_features = text_features
        self.class_idx = class_idx

    def __call__(self, model_output):
        # model_output = image_features [1, D]
        return (model_output @ self.text_features[self.class_idx]).sum()


def generate_attention_heatmap(image, model, preprocess, class_text_features):
    model.eval()
    device = next(model.parameters()).device
    vision_model = model.visual

    # ==============================
    # 1. Load Image
    # ==============================
    if isinstance(image, Image.Image):
        raw_img = image
    else:
        raw_img = Image.open(image).convert("RGB")

    img_np = np.array(raw_img)
    input_tensor = preprocess(raw_img).unsqueeze(0).to(device)

    # ==============================
    # 2. Get CLIP Prediction
    # ==============================
    with torch.no_grad():
        image_features = model.encode_image(input_tensor)
        image_features /= image_features.norm(dim=-1, keepdim=True)

        text_features = class_text_features.to(device)
        text_features /= text_features.norm(dim=-1, keepdim=True)

        logits = (image_features @ text_features.T) * model.logit_scale.exp()
        probs = logits.softmax(dim=-1)

        top1_idx = probs.argmax(dim=-1).item()

    # ==============================
    # 3. Grad-CAM Setup
    # ==============================
    #  Better layer than ln_1 
    target_layers = [vision_model.transformer.resblocks[9].ln_2]#9.ln2

    def reshape_transform(tensor, height=16, width=16):
        result = tensor[:, 1:, :]  # remove CLS token
        result = result.reshape(tensor.size(0), height, width, tensor.size(2))
        result = result.transpose(2, 3).transpose(1, 2)
        return result

    # Use correct CLIP target
    targets = [ClipOutputTarget(text_features, top1_idx)]

    cam = GradCAMPlusPlus(
        model=vision_model,
        target_layers=target_layers,
        reshape_transform=reshape_transform
    )

    # ==============================
    # 4. Generate CAM
    # ==============================
    grayscale_cam = cam(input_tensor=input_tensor, targets=targets)[0]

    # ==============================
    # 5. Resize + Normalize
    # ==============================
    heatmap_resized = cv2.resize(
        grayscale_cam, (img_np.shape[1], img_np.shape[0])
    )

    heatmap_resized = (heatmap_resized - heatmap_resized.min()) / (
        heatmap_resized.max() - heatmap_resized.min() + 1e-8
    )

    # ==============================
    # 6. Overlay
    # ==============================
    visualization = show_cam_on_image(
        img_np.astype(np.float32) / 255.0,
        heatmap_resized,
        use_rgb=True
    )

    # ==============================
    # 7. Encode Base64
    # ==============================
    visualization_bgr = cv2.cvtColor(visualization, cv2.COLOR_RGB2BGR)
    success, buffer = cv2.imencode(".png", visualization_bgr)

    if not success:
        raise ValueError("Failed to encode heatmap")

    heatmap_base64 = base64.b64encode(buffer).decode("utf-8")

    return f"data:image/png;base64,{heatmap_base64}"