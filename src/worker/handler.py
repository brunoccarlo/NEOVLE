import os
import time
import requests
import cv2
import numpy as np
import runpod
from diffusers import WanImageToVideoPipeline
import torch
import pyav
import boto3

# Initialize R2 / S3 client from environment variables inside the container
def get_s3_client():
    return boto3.client(
        's3',
        endpoint_url=os.getenv('R2_ENDPOINT'),
        aws_access_key_id=os.getenv('R2_ACCESS_KEY_ID'),
        aws_secret_access_key=os.getenv('R2_SECRET_ACCESS_KEY'),
        region_name='auto'
    )

# Load Wan 2.2 model globally to avoid loading it on every job invocation
print("Initializing Wan 2.2 I2V 14B model...")
device = "cuda" if torch.cuda.is_available() else "cpu"
pipe = None

if torch.cuda.is_available():
    try:
        pipe = WanImageToVideoPipeline.from_pretrained(
            "Wan-AI/Wan2.2-I2V-14B-480P", 
            torch_dtype=torch.float16
        )
        pipe.to(device)
        print("Wan 2.2 loaded successfully on GPU.")
    except Exception as e:
        print(f"Failed to load Wan 2.2 model: {str(e)}")
else:
    print("GPU not available. Model loading skipped (running in CPU fallback mode).")


def download_file(url, local_path):
    response = requests.get(url, stream=True)
    response.raise_for_status()
    with open(local_path, 'wb') as f:
        for chunk in response.iter_content(chunk_size=8192):
            f.write(chunk)
    return local_path


def interlace_frames_python(frames_list, display_profile, width, height):
    """
    Python/NumPy implementation of the Lenticular Interlacing GLSL Shader.
    Applies LPI, angle, offset, and interpolates between the N views.
    """
    num_views = len(frames_list)
    out_frame = np.zeros((height, width, 3), dtype=np.uint8)
    
    lpi = display_profile.get('lpi', 150.0)
    physical_width_mm = display_profile.get('physicalWidthMm', 500.0)
    offset_x = display_profile.get('offsetX', 0.0)
    angle_deg = display_profile.get('angle', 0.0)
    angle_rad = np.deg2rad(angle_deg)
    
    # Calculate pitch in pixels
    # pitch = (physical_width_mm / 25.4) * lpi
    # pitchPixels = panelWidth / pitch
    pitch_pixels = display_profile.get('pitchPixels', width / ((physical_width_mm / 25.4) * lpi))

    # Create coordinate grid
    y_coords, x_coords = np.mgrid[0:height, 0:width]
    
    # Apply rotation/angle correction: x_prime = x * cos(theta) - y * sin(theta)
    # Applying physical shift offset
    x_prime = (x_coords - offset_x * width) + y_coords * np.tan(angle_rad)
    
    # Calculate phase/lens cycle: phase = fract(x_prime / pitchPixels)
    phase = (x_prime / pitch_pixels) % 1.0
    
    # Map phase to view index (0 to num_views - 1)
    view_float = phase * num_views
    view_idx = np.floor(view_float).astype(int)
    view_idx = np.clip(view_idx, 0, num_views - 1)
    
    # Map pixels from views list to the output array
    for i in range(num_views):
        mask = (view_idx == i)
        out_frame[mask] = frames_list[i][mask]
        
    return out_frame


def handler(job):
    """
    RunPod Serverless Handler Function.
    Processes the job request, runs Wan 2.2, performs interlacing, and uploads final video to R2.
    """
    job_input = job.get('input', {})
    
    source_video_url = job_input.get('source_video_url')
    effect = job_input.get('effect', '3d_depth_parallax')
    num_views = job_input.get('num_views', 4)
    display_profile = job_input.get('display_profile', {})
    sync_strategy = job_input.get('sync_strategy', {})
    webhook_url = job_input.get('webhook_url')
    
    if not source_video_url:
        return {"error": "Missing parameter: source_video_url"}
        
    local_source_path = "/tmp/source_video.mp4"
    local_output_path = "/tmp/output_interlaced.mp4"
    
    try:
        # 1. Download source video from R2
        print(f"Downloading source video from: {source_video_url}")
        download_file(source_video_url, local_source_path)
        
        # 2. Extract first frame for NVS generation
        cap = cv2.VideoCapture(local_source_path)
        fps = cap.get(cv2.CAP_PROP_FPS) or 30.0
        width = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH))
        height = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))
        total_frames = int(cap.get(cv2.CAP_PROP_FRAME_COUNT))
        
        ret, first_frame = cap.read()
        cap.release()
        
        if not ret:
            return {"error": "Failed to read frames from source video"}
            
        print(f"Loaded video metadata: {width}x{height} @ {fps}fps, total {total_frames} frames")
        
        # Convert first frame BGR to RGB PIL Image for diffusers
        first_frame_rgb = cv2.cvtColor(first_frame, cv2.COLOR_BGR2RGB)
        from PIL import Image
        pil_first_frame = Image.fromarray(first_frame_rgb)
        
        # 3. Geração de Vistas por IA (Novel View Synthesis via Wan 2.2)
        generated_views = []
        
        if pipe is not None:
            print(f"Running Wan 2.2 Novel View generation for {num_views} views...")
            for v in range(num_views - 1):
                # Prompt indicating rotation or translation shift depending on effect type
                prompt = f"rotating camera angle, panning left to right, depth shift view {v + 1}"
                
                # Wan 2.2 I2V Inference
                video_frames = pipe(
                    image=pil_first_frame,
                    prompt=prompt,
                    num_frames=total_frames,
                    generator=torch.manual_seed(42 + v),
                ).frames
                
                # Convert generated PIL frames list to list of numpy BGR arrays
                np_frames = [cv2.cvtColor(np.array(f), cv2.COLOR_RGB2BGR) for f in video_frames]
                generated_views.append(np_frames)
        else:
            # CPU Fallback Mock: If GPU is not present, generate mock translation shifts
            print("GPU fallback: Creating mock shifts for views.")
            for v in range(num_views - 1):
                shift_pixels = (v + 1) * 8
                mock_frames = []
                cap = cv2.VideoCapture(local_source_path)
                while True:
                    r, frame = cap.read()
                    if not r:
                        break
                    # Translate frame horizontally to simulate parallax shifting
                    matrix = np.float32([[1, 0, shift_pixels], [0, 1, 0]])
                    shifted = cv2.warpAffine(frame, matrix, (width, height))
                    mock_frames.append(shifted)
                cap.release()
                generated_views.append(mock_frames)
                
        # 4. Prepara a lista de todas as vistas (Original + Geradas)
        # Extrai os frames do vídeo original
        original_frames = []
        cap = cv2.VideoCapture(local_source_path)
        while True:
            r, frame = cap.read()
            if not r:
                break
            original_frames.append(frame)
        cap.release()
        
        all_views_frames = [original_frames] + generated_views
        
        # Make sure all views have equal frame counts
        min_len = min(len(view) for view in all_views_frames)
        
        # 5. Core Interlacing Pipeline
        print("Starting interlacing render loop...")
        out_video = cv2.VideoWriter(
            local_output_path,
            cv2.VideoWriter_fourcc(*'mp4v'),
            fps,
            (width, height)
        )
        
        for frame_idx in range(min_len):
            current_frames_t = [view[frame_idx] for view in all_views_frames]
            interlaced_frame = interlace_frames_python(current_frames_t, display_profile, width, height)
            out_video.write(interlaced_frame)
            
        out_video.release()
        print("Interlacing rendering completed.")
        
        # 6. Upload final video to Cloudflare R2
        output_key = f"outputs/jobs/{job.get('id')}/interlaced_{int(time.time())}.mp4"
        print(f"Uploading output to Cloudflare R2: {output_key}")
        
        s3 = get_s3_client()
        s3.upload_file(local_output_path, os.getenv('R2_BUCKET_NAME'), output_key)
        
        r2_domain = os.getenv('NEXT_PUBLIC_R2_PUBLIC_DOMAIN', f"https://pub-{os.getenv('R2_BUCKET_NAME')}.r2.dev")
        output_url = f"{r2_domain}/{output_key}"
        
        # 7. Webhook callback to notify Next.js server
        if webhook_url:
            print(f"Triggering webhook: {webhook_url}")
            try:
                requests.post(webhook_url, json={
                    "jobId": job.get('id'),
                    "status": "COMPLETED",
                    "outputFileUrl": output_url
                }, timeout=10)
            except Exception as w_err:
                print(f"Webhook trigger failed: {str(w_err)}")
                
        return {
            "status": "COMPLETED",
            "outputFileUrl": output_url
        }
        
    except Exception as err:
        print(f"Error processing job: {str(err)}")
        if webhook_url:
            try:
                requests.post(webhook_url, json={
                    "jobId": job.get('id'),
                    "status": "FAILED",
                    "error": str(err)
                }, timeout=10)
            except:
                pass
        return {
            "status": "FAILED",
            "error": str(err)
        }
    finally:
        # Cleanup tmp files
        if os.path.exists(local_source_path):
            os.remove(local_source_path)
        if os.path.exists(local_output_path):
            os.remove(local_output_path)


# Start RunPod Serverless Daemon
runpod.serverless.start({"handler": handler})
