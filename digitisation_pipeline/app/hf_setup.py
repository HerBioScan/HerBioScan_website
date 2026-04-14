from transformers import AutoProcessor, Qwen2_5_VLForConditionalGeneration

MODEL_ID = "Qwen/Qwen2.5-VL-3B-Instruct"
SAVE_DIR = "../models/qwen-vl"

processor = AutoProcessor.from_pretrained(MODEL_ID)
processor.save_pretrained(SAVE_DIR)

model = Qwen2_5_VLForConditionalGeneration.from_pretrained(MODEL_ID)
model.save_pretrained(SAVE_DIR)