"""Behind the start and behind the finish the world goes on as its own mirror image. The mirrors are upright planes across the road at s = 0 and at s = R.L; src/world/ends.ts is the same for the game.

end = 1: behind the start, 2: behind the finish. The image of (s, d) is (-s, d) or (2 R.L - s, d) at the same height; nothing of the stage reaches over the planes."""
import numpy as np
from film import R, sd

REACH = 300.0                                                                              # metres of world behind each end
FURNITURE = 230.0                                                                          # so far there are posts, poles and culverts
_p, _h = R.xy(np.array([0.0, R.L]), np.zeros(2)), (R.HEAD[0], R.HEAD[-1])
AT = {1: _p[0], 2: _p[1]}; DIR = {1: -np.array([np.sin(_h[0]), np.cos(_h[0])]), 2: np.array([np.sin(_h[1]), np.cos(_h[1])])}      # a point of the plane, the direction away from the stage


def over(P, end):
    """Distance of points (n, 2 or 3) from the plane, > 0 = behind it."""
    return (np.asarray(P, float)[..., :2] - AT[end]) @ DIR[end]


def image(P, end):
    """The image of points (n, 2 or 3); the image of an image is the original."""
    P = np.array(P, float); P[..., :2] -= 2 * over(P, end)[..., None] * DIR[end]; return P


def turn(a, end):
    """Turn about Z (counter-clockwise from above) of the image of a thing whose own x axis stays exact. Its own y axis is turned round, so the tilt about X changes its sign, the one about Y does not."""
    return 2 * np.arctan2(DIR[end][1], DIR[end][0]) + np.pi - a


def matrix(M, end):
    """Matrix of a thing whose +Y looks along the road: a true turn, not a reflection, so that prints and reflectors look at the driver as they do on the stage."""
    N = np.array(M, float); A = N[:3, :3]; A[:2] -= 2 * np.outer(DIR[end], DIR[end] @ A[:2]); A[:, 1] *= -1; N[:3, 3] = image(N[:3, 3], end); return N


def fold(P):
    """Originals of points anywhere, and the end behind which each of them lies (0 = beside the stage)."""
    P = np.array(P, float); e = np.zeros(len(P), int)
    for end in (1, 2): k = over(P, end) > 1e-3; P[k] = image(P[k], end); e[k] = end
    return P, e


def along(s, end):
    """Metres along the road from the plane to the place s, and the s of its image."""
    return (s, -s) if end == 1 else (R.L - s, 2 * R.L - s)
