# Use official PyTorch GPU image as base
FROM runpod/pytorch:2.5.0-py3.11-cuda12.4.1-devel-ubuntu22.04

# Set non-interactive installer environment
ENV DEBIAN_FRONTEND=noninteractive

# Install system dependencies (FFmpeg, OpenCV dependencies, etc.)
RUN apt-get update && apt-get install -y --no-install-recommends \
    ffmpeg \
    libsm6 \
    libxext6 \
    libgl1-mesa-glx \
    git \
    wget \
    && rm -rf /var/lib/apt/lists/*

# Set working directory
WORKDIR /app

# Install Python ML dependencies
RUN pip install --no-cache-dir \
    runpod \
    diffusers \
    transformers \
    accelerate \
    xformers \
    opencv-python \
    numpy \
    pillow \
    requests \
    boto3 \
    pyav

# Clone/download Depth-Anything-v2 and SAM 2 for pipeline checks
RUN git clone https://github.com/DepthAnything/Depth-Anything-V2.git /app/depth_anything_v2 && \
    pip install --no-cache-dir -e /app/depth_anything_v2

# Copy the inference, preprocessing, and interleaving Python script codes
COPY handler.py /app/handler.py
COPY utils/ /app/utils/

# pre-download Wan 2.2 model weights during Docker build step to optimize cold starts
ENV HF_HUB_ENABLE_HF_TRANSFER=1
RUN python -c "from diffusers import DiffusionPipeline; import os; os.environ['HF_HUB_DISABLE_SYMLINKS_WARNING'] = '1'; DiffusionPipeline.download('Wan-AI/Wan2.2-I2V-14B-480P')"

# Start the RunPod Serverless handler
CMD ["python", "-u", "/app/handler.py"]
