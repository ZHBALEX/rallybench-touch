"""Finished files from BUILD_DIR/stage into public/assets/stage, for steps that ran on a computer without node:    python pipeline/stage/publish.py props.pack props_base.avif …"""
import sys
from film import place

for name in sys.argv[1:]: place(name)
