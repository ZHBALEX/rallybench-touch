"""stage/run.pack: the drive of the film (120 Hz) and its cameras (30 Hz), with time, exposure and sun of every shot.

    FILM_DIR=… BUILD_DIR=… python pipeline/stage/make_run.py

Sources: sim/run.npz (drive.py), sim/motion.npz (rain and splashes), sim/edit_cam_*.npz (cameras of all shots, exported from the finished scenes), shot.SHOTS."""
import inspect, json, os
import numpy as np
from film import FILM, publish, sim
import env_scene, shot

run = sim("run"); step = 2; k = slice(None, None, step); names = "t s d x y yaw v ax ay slide steer wheel zb pitch roll gear rpm spinf spinr hyaw hpitch hroll acz yawrate".split()
A = {n: run[n][k].astype(np.float32) for n in names}; A.update({n: run[n][k].astype(np.float32) for n in ("wz", "load", "ground")}); m = sim("motion"); assert np.array_equal(m["t"], run["t"]); A.update(rain=m["rain"][k].astype(np.float32), spray=m["spray"][k].astype(np.float32))

SUN = {p.name: p.default for p in inspect.signature(env_scene.sun).parameters.values() if p.default is not p.empty}; at = lambda n, t: float(np.interp(t, run["t"], run[n])); r = lambda v, n=6: round(float(v), n)
cut = {q["shot"]: q for q in json.load(open(os.path.join(FILM, "assets", "cut_final.json")))}; shots = {}
for name, sh in shot.SHOTS.items():
    c = sim("edit_cam_" + name); t0, n = float(c["t0"]), len(c["cam"]); A["cam_" + name] = c["cam"].transpose(0, 2, 1).reshape(n, 16).astype(np.float32); fov = np.degrees(c["angle"])
    q = dict(t0=r(t0), n=n, fps=30, s0=r(at("s", t0), 3), s1=r(at("s", t0 + (n - 1) / 30), 3), inside=bool(sh.get("inside")), ev=sh["ev"], fov=r(fov[0], 3), fstop=r(c["fstop"][0], 2), focus=r(c["focus"][0], 3), shutter=r(c["shutter"], 3))
    if "pev" in sh: q["pev"] = sh["pev"]
    if np.ptp(fov) > .01: A["fov_" + name] = fov.astype(np.float32)
    if np.ptp(c["focus"]) > .01: A["focus_" + name] = c["focus"].astype(np.float32)
    if sh.get("sun"):
        s = {**SUN, **sh["sun"]}; s["color"] = list(s["color"]); s["keys"] = [dict(frame=f, t=r(t0 + (f - 1) / 30, 4), s=r(at("s", t0 + (f - 1) / 30), 2), k=v) for f, v in sh.get("sun_keys", [(1, 1)])]; q["sun"] = s
    if name in cut: q["cut"] = {a: cut[name][a] for a in ("from", "frames", "ev", "temp") if a in cut[name]}
    shots[name] = q
note = ("One value every 1/hz s. x y zb = origin of the car space; car matrix = T(x, y, zb) Rz(-yaw) Rx(pitch) Ry(roll). wz = height of the four hubs' contact points in the world (FL FR RL RR), load in N, ground = height below the tyres. "
        "steer = angle of the front wheels, wheel = steering wheel in degrees, spinf / spinr = turned angle of the wheels. Helmet: rest matrix * Rz(-hyaw) Rx(hpitch) Ry(hroll). acz = vertical acceleration of the body. rain, spray: 0..1, water on the windscreen. "
        "cam_*: camera to world, column-major, X right, Y up, -Z forward; frame f (from 1) is row f - 1 at the time t0 + (f - 1) / fps. fov = horizontal field of view in degrees at 16:9, fov_* / focus_* per frame where it changes. "
        "ev = exposure of the test pictures, pev = of the finished film where it differs, cut = part of the shot that is in the film. sun: azimuth / elevation in degrees (azimuth like a heading), keys: k scales power, haze and glow; no sun = closed clouds.")
publish("run.pack", dict(hz=240 // step, n=len(A["t"]), duration=r(run["t"][-1]), note=note, shots=shots, **shots), A)
print({k: (v["t0"], v["n"], v["s0"], v["s1"]) for k, v in shots.items()})
