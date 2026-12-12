"""Make PNGs carrying ComfyUI-style metadata, the way ComfyUI saves them.

ComfyUI writes two PNG text chunks: 'prompt' (the API graph, JSON keyed by node id) and
'workflow' (the UI graph). This reproduces both so kehys's reader can be tested without
a generator in the loop.
"""
import json
import os
import sys

from PIL import Image, ImageDraw
from PIL.PngImagePlugin import PngInfo

out = sys.argv[1] if len(sys.argv) > 1 else "./comfyset"
os.makedirs(out, exist_ok=True)

POSITIVE = ("a lone lighthouse on a basalt cliff, storm light, 35mm, kodachrome, "
            "volumetric fog, cold blue hour")
NEGATIVE = "blurry, watermark, text, signature, oversaturated"

# KSampler -> LoraLoader -> CheckpointLoaderSimple, so the model lookup has to follow a link.
graph = {
    "3": {"class_type": "KSampler",
          "inputs": {"seed": 778899001, "steps": 28, "cfg": 6.5,
                     "sampler_name": "dpmpp_2m", "scheduler": "karras", "denoise": 1.0,
                     "model": ["8", 0], "positive": ["6", 0], "negative": ["7", 0],
                     "latent_image": ["5", 0]}},
    "4": {"class_type": "CheckpointLoaderSimple",
          "inputs": {"ckpt_name": "juggernautXL_v9Rafael.safetensors"}},
    "5": {"class_type": "EmptyLatentImage",
          "inputs": {"width": 1344, "height": 896, "batch_size": 1}},
    "6": {"class_type": "CLIPTextEncode", "inputs": {"text": POSITIVE, "clip": ["4", 1]}},
    "7": {"class_type": "CLIPTextEncode", "inputs": {"text": NEGATIVE, "clip": ["4", 1]}},
    "8": {"class_type": "LoraLoader",
          "inputs": {"lora_name": "film_grain_v2.safetensors", "strength_model": 0.6,
                     "strength_clip": 0.6, "model": ["4", 0], "clip": ["4", 1]}},
}
workflow = {"last_node_id": 8, "nodes": [], "links": [], "version": 0.4}

for name, size, colour in [("comfy_a.png", (1024, 1024), (30, 50, 70)),
                           ("comfy_b.png", (1024, 1024), (60, 40, 60))]:
    im = Image.new("RGB", size, colour)
    d = ImageDraw.Draw(im)
    d.text((40, 40), f"{name}\n{size[0]}x{size[1]}\nComfyUI sample", fill=(230, 235, 245))
    info = PngInfo()
    info.add_text("prompt", json.dumps(graph))
    info.add_text("workflow", json.dumps(workflow))
    im.save(os.path.join(out, name), pnginfo=info)

# a plain JPEG next to them, to prove the panel still works without any prompt
Image.new("RGB", (1000, 1500), (90, 70, 40)).save(os.path.join(out, "plain_c.jpg"), quality=85)

# A1111 saved to JPEG: the recipe lives in Exif UserComment, not in a text chunk.
A1111 = (
    "a rain-soaked neon alley, reflected signage, anamorphic flare, 35mm\n"
    "Negative prompt: lowcontrast, badhands, jpeg artifacts\n"
    "Steps: 24, Sampler: DPM++ 2M Karras, CFG scale: 7, Seed: 81234, "
    "Size: 832x1216, Model: hassakuXL_v14, Denoising strength: 0.45, "
    "Civitai resources: [{\"modelName\":\"detail slider\",\"type\":\"lora\"}]"
)
exif = Image.Exif()
exif[37510] = "UNICODE\x00" + A1111
Image.new("RGB", (832, 1216), (25, 25, 40)).save(
    os.path.join(out, "a1111_jpeg.jpg"), quality=85, exif=exif)

# An unknown text blob (no graph, no A1111 tail): it must still show and copy.
odd = Image.new("RGB", (900, 900), (40, 40, 25))
info = PngInfo()
info.add_text("Description", "hand-written note about the plate: plate 12, second state")
odd.save(os.path.join(out, "note_png.png"), pnginfo=info)
print(f"{out}: 2 ComfyUI PNGs, 1 plain JPEG, 1 A1111 JPEG, 1 note PNG")
