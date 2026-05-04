import torch
print(torch.cuda.is_available())  # Returns True if CUDA is available
print(torch.cuda.device_count())  # Returns the number of GPUs
print(torch.cuda.get_device_name(0)) # Returns name of the first GPU (e.g., "NVIDIA RTX 4070")
