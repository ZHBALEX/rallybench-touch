"""Sky and fog of the film as plain numbers and numpy functions, the same as the shader nodes in the film's env_scene.py (functions sky, sun, sun_keys, atmos_group). Reference for ambient.wgsl."""
import numpy as np

FOG = dict(density=.0006, ground=.0009, height=5.0, color=(.62, .665, .70), gain=1.0, maxLength=900.0, mixP=.45, mixMid=.55, openPow=1.25, openGain=.93, openBase=.035,
           sunPow1=26.0, sunGain1=2.6, sunPow2=5.0, sunGain2=.55, sunBase=.06, sunOpenPow=.8)
SKY = dict(strength=.62, horizon=.085, zMin=.004, fogShare=.93, glowPow1=90.0, glowGain1=3.4, glowPow2=9.0, glowGain2=.55)
SUN = dict(hero=dict(azimuth=-41.0, elevation=9.0, power=3.4, haze=.8, color=(1.0, .72, .44), size=1.6, skyGain=.75))


def sun_dir(azimuth, elevation):
    """Unit vector to the sun from degrees; azimuth like headings (0 = +Y, 90 = +X)."""
    a, e = np.radians(azimuth), np.radians(elevation); return np.array([np.sin(a) * np.cos(e), np.cos(a) * np.cos(e), np.sin(e)])


def sky_mix(rad, z):
    """Radiance of the picture x strength -> what the film's world shows for a direction with the height z, sun off."""
    f = np.exp(-SKY["horizon"] / np.maximum(z, SKY["zMin"]))[..., None]; return np.asarray(FOG["color"], np.float32) * SKY["fogShare"] * (1 - f) + rad * f


def sky_glow(d, sun, k=1.0, haze=.8, color=(1.0, .72, .44)):
    """Added in front of the sky gain when the sun is out."""
    c = np.maximum(d @ sun, 0); return (c ** SKY["glowPow1"] * SKY["glowGain1"] + c ** SKY["glowPow2"] * SKY["glowGain2"])[..., None] * haze * k ** .8 * np.asarray(color)


def fog(cam, P, openness, sun=None, haze=0.0, color=(1.0, .72, .44)):
    """(amount, light) of the fog between the point P (..., 3) and the viewer cam (..., 3). openness(xy) -> 0..1. haze = SunGain."""
    P = np.asarray(P, np.float64); v = np.asarray(cam) - P; ln = np.linalg.norm(v, axis=-1); I = v / np.maximum(ln, 1e-9)[..., None]; ln = np.minimum(ln, FOG["maxLength"]); mid, org = P + I * (ln * .5)[..., None], P + I * ln[..., None]
    A = openness(P[..., :2]) * FOG["mixP"] + openness(mid[..., :2]) * FOG["mixMid"]; rho = lambda p: np.exp(-p[..., 2] / FOG["height"]) * FOG["ground"] + FOG["density"]
    amount = 1 - np.exp(-(rho(P) + rho(org) + 4 * rho(mid)) / 6 * ln); light = np.asarray(FOG["color"]) * ((A ** FOG["openPow"] * FOG["openGain"] + FOG["openBase"]) * FOG["gain"])[..., None]
    if sun is not None and haze:
        c = np.maximum(-(I @ sun), 0); light = light + np.asarray(color) * ((c ** FOG["sunPow1"] * FOG["sunGain1"] + c ** FOG["sunPow2"] * FOG["sunGain2"] + FOG["sunBase"]) * A ** FOG["sunOpenPow"] * haze)[..., None]
    return amount, light


class Openness:
    """env_open.npz read the way the film's image texture does it: texel i covers x0 + 3 i .. x0 + 3 (i + 1), linear between the texel centres, clamped."""
    def __init__(s, x0, y0, a, step=3.0): s.x0, s.y0, s.a, s.step = float(x0), float(y0), np.asarray(a), step        # a[row = y, column = x]
    def __call__(s, xy):
        h, w = s.a.shape; x = np.clip((xy[..., 0] - s.x0) / s.step - .5, 0, w - 1); y = np.clip((xy[..., 1] - s.y0) / s.step - .5, 0, h - 1); i, j = np.minimum(x.astype(int), w - 2), np.minimum(y.astype(int), h - 2); u, v = x - i, y - j; a = s.a
        return (a[j, i] * (1 - u) + a[j, i + 1] * u) * (1 - v) + (a[j + 1, i] * (1 - u) + a[j + 1, i + 1] * u) * v


def meta():
    """For the packs: numbers and formulas."""
    return dict(sky=dict(SKY, formula="z = dir.z; f = exp(-horizon / max(z, zMin)); base = mix(fog.color * fogShare, hdri * strength, f). With the sun k = 0..1 (script of the weather): sky = (base + sunColor * haze * k^.8 * (c^glowPow1 * glowGain1 + c^glowPow2 * glowGain2)) * mix(1, sun.skyGain, k), c = max(dot(dir, sunDir), 0)"),
                fog=dict(FOG, formula="For camera, mirror and glass rays, not for diffuse light and shadows. l = min(length of the ray, maxLength); P = hit point, org = P towards the viewer by l, mid = half way; A = open(P.xy) * mixP + open(mid.xy) * mixMid; rho(p) = density + ground * exp(-p.z / height), p.z = world z; amount = 1 - exp(-l * (rho(P) + 4 rho(mid) + rho(org)) / 6); light = color * (A^openPow * openGain + openBase) * gain + sunColor * haze * k^.8 * A^sunOpenPow * (c^sunPow1 * sunGain1 + c^sunPow2 * sunGain2 + sunBase), c = max(dot(ray direction away from the viewer, sunDir), 0); result = mix(surface, light, amount). The sky itself gets no fog."),
                sun={k: dict(v, dir=[float(x) for x in sun_dir(v["azimuth"], v["elevation"])], lamp="Blender sun lamp: power * k * color = irradiance on a plate that faces the sun (radiance of a white plate = power * k * color / pi), angle size degrees") for k, v in SUN.items()})
