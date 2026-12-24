"""How much light comes through which window in the film itself? Renders a frame of the main shot with the film's own scene (forest, sky, lamps) in several versions and keeps the light passes apart from the colours.
Variants: film (as it is) · nofill (without the four soft lamps) · black (nofill, side and rear panes let no light in) · clear (nofill, side and rear panes are nothing but a tinted hole for the light) · fillclear (lamps on, panes clear)
Why: in the film light that a rough surface finds by chance behind a side pane is lost (no caustics), only light sampled on purpose passes. in_light.py has to do the same to look like the film.
Writes BUILD_DIR/car_in/film/<frame>_<variant>.exr (multi-layer: Combined, DiffDir, DiffInd, DiffCol, GlossDir, GlossInd, GlossCol, Normal, Depth).
Usage: blender -b --python in_film.py -- [frames=150] [w=1280] [spp=128] [v=film,nofill,black,clear]"""
import os, sys
sys.dont_write_bytecode = True; FILM = os.environ["FILM_DIR"].replace("\\", "/"); OUT = os.environ["BUILD_DIR"].replace("\\", "/") + "/car_in/film"; os.makedirs(OUT, exist_ok=True); os.chdir(FILM); sys.path.insert(0, FILM + "/assets")
import bpy, shot, layers

a = dict(x.split("=", 1) for x in sys.argv[sys.argv.index("--") + 1:]); fr = [int(x) for x in a.get("frames", "150").split(",")]; w = int(a.get("w", 1280)); sh = shot.assemble("hero", dict(frames=a.get("frames", "150"), parts="cabin,driver,wheel,car", rain="0", chunk="1")); shot.quality(int(a.get("spp", 128)), w, w * 9 // 16, dict(noise=".004")); s = bpy.context.scene; s.render.use_motion_blur = False
L = bpy.context.view_layer; L.use_pass_diffuse_direct = L.use_pass_diffuse_indirect = L.use_pass_diffuse_color = L.use_pass_glossy_direct = L.use_pass_glossy_indirect = L.use_pass_glossy_color = L.use_pass_normal = L.use_pass_z = True; i = s.render.image_settings
try: i.media_type = "MULTI_LAYER_IMAGE"
except Exception as e: print("media type:", e)
i.file_format = "OPEN_EXR_MULTILAYER"; i.color_depth = "16"; i.exr_codec = "ZIP"; print("layers:", [x.name for x in s.view_layers], "lamps", [(o.name, round(o.data.energy, 2)) for o in bpy.data.objects if o.type == "LIGHT" and not o.hide_render])


def panes(kind):
    for m in bpy.data.materials:
        if not m.name.startswith("CAR_GLASS"): continue
        nt = m.node_tree; out = next(n for n in nt.nodes if n.type == "OUTPUT_MATERIAL"); keep = nt.nodes.get("KEEP")
        if keep is None: keep = nt.nodes.new("ShaderNodeAddShader"); keep.name = "KEEP"; nt.links.new(out.inputs[0].links[0].from_socket, keep.inputs[0])
        if kind == "film": nt.links.new(keep.outputs[0], out.inputs[0]); continue
        lp = nt.nodes.new("ShaderNodeLightPath"); mx = nt.nodes.new("ShaderNodeMixShader"); tr = nt.nodes.new("ShaderNodeBsdfTransparent"); c = (0, 0, 0, 1) if kind == "black" else (.84, .90, .87, 1); tr.inputs[0].default_value = c; mt = nt.nodes.new("ShaderNodeMath"); mt.operation = "MAXIMUM"; nt.links.new(lp.outputs["Is Shadow Ray"], mt.inputs[0]); nt.links.new(lp.outputs["Is Diffuse Ray"], mt.inputs[1]); nt.links.new(mt.outputs[0], mx.inputs[0]); nt.links.new(keep.outputs[0], mx.inputs[1]); nt.links.new(tr.outputs[0], mx.inputs[2]); nt.links.new(mx.outputs[0], out.inputs[0])


for f in fr:
    s.frame_set(f)
    for v in a.get("v", "film,nofill,black,clear").split(","):
        panes("clear" if v.endswith("clear") else "black" if v == "black" else "film"); [setattr(o, "hide_render", v not in ("film", "fillclear")) for o in bpy.data.objects if o.type == "LIGHT" and o.name.startswith("FILL_")]; s.render.filepath = f"{OUT}/{f:04d}_{v}.exr"; bpy.ops.render.render(write_still=True); shot.log("rendered", f, v)
