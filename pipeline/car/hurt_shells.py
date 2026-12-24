"""The shells of the four extra lamps, whole. The game's car has only what can be seen while they are on it; hurt.py takes the missing pieces from here.
    FILM_DIR=<film project> BUILD_DIR=<folder> blender -b --python pipeline/car/hurt_shells.py -- <out.npz>"""
import os, sys; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from out_lib import *
import bpy

open_car(); L = [read_object(o) for o in sorted((o for o in bpy.data.objects if o.name.startswith("AUX_SHELL_")), key=lambda o: o.name)]
np.savez(sys.argv[-1], P=np.concatenate([q["V"][q["T"]] for q in L]).astype(np.float32), N=np.concatenate([q["CN"] for q in L]).astype(np.float32), which=np.concatenate([np.full(len(q["T"]), i) for i, q in enumerate(L)])); log(len(L), "shells")
