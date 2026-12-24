"""Background of the loading screen from a graded frame of the film (1920 x 1080, without caption).
    python src/ui/build/still.py FRAME.png public/assets/ui/still.avif [quality]"""
import os, sys
from PIL import Image
src, dst = sys.argv[1:3]; q = int(sys.argv[3]) if len(sys.argv) > 3 else 52
im = Image.open(src).convert("RGB"); assert im.size == (1920, 1080), im.size
im.save(dst + ".tmp", "AVIF", quality=q, speed=2, subsampling="4:2:0"); os.replace(dst + ".tmp", dst); print(dst, os.path.getsize(dst) // 1024, "kB")
