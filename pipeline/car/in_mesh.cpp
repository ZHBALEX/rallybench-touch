// Mesh tools for the inside of the car, called from Python through ctypes (see in_lib.py, which also compiles this file):
// ray tests (what can be seen from where), cutting a surface into charts, flattening the charts, packing them into an atlas, rasterising triangles in the atlas.
#include <algorithm>
#include <atomic>
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <cstring>
#include <future>
#include <map>
#include <numeric>
#include <queue>
#include <thread>
#include <unordered_map>
#include <vector>
using namespace std;
typedef uint32_t u32; typedef uint64_t u64;
struct V { float x, y, z; };
static inline V operator+(V a, V b) { return {a.x + b.x, a.y + b.y, a.z + b.z}; }
static inline V operator-(V a, V b) { return {a.x - b.x, a.y - b.y, a.z - b.z}; }
static inline V operator*(V a, float s) { return {a.x * s, a.y * s, a.z * s}; }
static inline float dot(V a, V b) { return a.x * b.x + a.y * b.y + a.z * b.z; }
static inline V cross(V a, V b) { return {a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x}; }
static inline float len(V a) { return sqrtf(dot(a, a)); }
static inline V norm(V a) { float l = len(a); return l > 1e-20f ? a * (1 / l) : V{0, 0, 1}; }
static int NT = 8;
extern "C" void set_threads(int n) { NT = n; }
template <class F> static void pfor(size_t n, size_t grain, F f) {
  atomic<size_t> at{0}; vector<thread> t; auto w = [&] { for (;;) { size_t b = at.fetch_add(grain); if (b >= n) break; f(b, min(n, b + grain)); } };
  for (int i = 1; i < NT && (size_t)i * grain < n; i++) t.emplace_back(w);
  w(); for (auto &x : t) x.join();
}

// ---------------------------------------------------------------------------------------------------------------------------- rays
struct Node { float lo[3]; u32 a; float hi[3]; u32 n; };                       // n > 0: leaf with triangles a .. a+n, otherwise the children are a and a+1
struct Bvh { vector<Node> N; vector<float> tri; vector<u32> id; };
struct Builder {
  const V *P; const u32 *T; vector<float> C, B; vector<u32> idx; vector<Node> N; atomic<u32> next{1};
  void run(u32 node, u32 b, u32 e, int depth) {
    Node &q = N[node]; float lo[3] = {1e30f, 1e30f, 1e30f}, hi[3] = {-1e30f, -1e30f, -1e30f}, cl[3] = {1e30f, 1e30f, 1e30f}, ch[3] = {-1e30f, -1e30f, -1e30f};
    for (u32 i = b; i < e; i++) { const float *x = &B[idx[i] * 6u], *c = &C[idx[i] * 3u]; for (int k = 0; k < 3; k++) { lo[k] = min(lo[k], x[k]); hi[k] = max(hi[k], x[k + 3]); cl[k] = min(cl[k], c[k]); ch[k] = max(ch[k], c[k]); } }
    for (int k = 0; k < 3; k++) { q.lo[k] = lo[k] - 1e-6f; q.hi[k] = hi[k] + 1e-6f; }
    if (e - b <= 4) { q.a = b; q.n = e - b; return; }
    const int NB = 16; float best = 1e30f; int ba = -1, bs = 0;
    for (int ax = 0; ax < 3; ax++) {
      float w = ch[ax] - cl[ax]; if (w < 1e-9f) continue;
      struct Bin { float lo[3] = {1e30f, 1e30f, 1e30f}, hi[3] = {-1e30f, -1e30f, -1e30f}; u32 n = 0; } bin[NB]; float s = NB / w * .9999f;
      for (u32 i = b; i < e; i++) { int k = min(NB - 1, (int)((C[idx[i] * 3u + ax] - cl[ax]) * s)); Bin &z = bin[k]; const float *x = &B[idx[i] * 6u]; z.n++; for (int j = 0; j < 3; j++) { z.lo[j] = min(z.lo[j], x[j]); z.hi[j] = max(z.hi[j], x[j + 3]); } }
      float ra[NB]; Bin r; u32 rn[NB];
      auto area = [](const Bin &z) { float a = z.hi[0] - z.lo[0], b = z.hi[1] - z.lo[1], c = z.hi[2] - z.lo[2]; return z.n ? a * b + b * c + c * a : 0.f; };
      auto add = [](Bin &z, const Bin &o) { z.n += o.n; for (int j = 0; j < 3; j++) { z.lo[j] = min(z.lo[j], o.lo[j]); z.hi[j] = max(z.hi[j], o.hi[j]); } };
      for (int k = NB - 1; k > 0; k--) { add(r, bin[k]); ra[k] = area(r); rn[k] = r.n; }
      Bin l; for (int k = 1; k < NB; k++) { add(l, bin[k - 1]); if (!l.n || !rn[k]) continue; float c = area(l) * l.n + ra[k] * rn[k]; if (c < best) { best = c; ba = ax; bs = k; } }
    }
    u32 m;
    if (ba < 0) m = (b + e) / 2;
    else { float w = ch[ba] - cl[ba], s = 16 / w * .9999f; m = u32(partition(idx.begin() + b, idx.begin() + e, [&](u32 i) { return min(15, (int)((C[i * 3u + ba] - cl[ba]) * s)) < bs; }) - idx.begin()); if (m == b || m == e) m = (b + e) / 2; }
    u32 c = next.fetch_add(2); q.a = c; q.n = 0;
    if (depth < 4 && e - b > 20000) { auto f = async(launch::async, [&] { run(c, b, m, depth + 1); }); run(c + 1, m, e, depth + 1); f.get(); }
    else { run(c, b, m, depth + 1); run(c + 1, m, e, depth + 1); }
  }
};
extern "C" void *bvh_new(const V *P, const u32 *T, size_t nt) {
  Builder b; b.P = P; b.T = T; b.C.resize(nt * 3); b.B.resize(nt * 6); b.idx.resize(nt); b.N.resize(max<size_t>(2, nt * 2));
  for (size_t i = 0; i < nt; i++) { b.idx[i] = u32(i); for (int k = 0; k < 3; k++) { float a = (&P[T[i * 3]].x)[k], c = (&P[T[i * 3 + 1]].x)[k], d = (&P[T[i * 3 + 2]].x)[k]; b.B[i * 6 + k] = min(a, min(c, d)); b.B[i * 6 + 3 + k] = max(a, max(c, d)); b.C[i * 3 + k] = (a + c + d) / 3; } }
  auto *r = new Bvh; if (nt) b.run(0, 0, u32(nt), 0); else { b.N[0] = {{0, 0, 0}, 0, {0, 0, 0}, 0}; }
  b.N.resize(b.next); r->N.swap(b.N); r->id = b.idx; r->tri.resize(nt * 9);
  for (size_t i = 0; i < nt; i++) for (int k = 0; k < 3; k++) memcpy(&r->tri[i * 9 + k * 3], &P[T[b.idx[i] * 3 + k]], 12);
  if (!nt) r->N.clear();
  return r;
}
extern "C" void bvh_free(void *h) { delete (Bvh *)h; }
struct Hit { float t; u32 tri; float u, v; };
template <bool ANY> static bool trace(const Bvh &b, V o, V d, float tmin, float tmax, Hit &h) {
  if (b.N.empty()) return false;
  float inv[3] = {1 / (fabsf(d.x) > 1e-12f ? d.x : 1e-12f), 1 / (fabsf(d.y) > 1e-12f ? d.y : 1e-12f), 1 / (fabsf(d.z) > 1e-12f ? d.z : 1e-12f)}, org[3] = {o.x, o.y, o.z}; u32 st[96]; int sp = 0; st[sp++] = 0; bool any = false; h.t = tmax;
  auto box = [&](const Node &n) { float a = tmin, c = h.t; for (int k = 0; k < 3; k++) { float x = (n.lo[k] - org[k]) * inv[k], y = (n.hi[k] - org[k]) * inv[k]; a = max(a, min(x, y)); c = min(c, max(x, y)); } return a <= c * 1.0000004f ? a : 1e30f; };
  if (box(b.N[0]) > 1e29f) return false;
  while (sp) {
    const Node &n = b.N[st[--sp]];
    if (n.n) {
      for (u32 i = n.a; i < n.a + n.n; i++) {
        const float *q = &b.tri[i * 9u]; V p0{q[0], q[1], q[2]}, e1 = V{q[3], q[4], q[5]} - p0, e2 = V{q[6], q[7], q[8]} - p0, pv = cross(d, e2); float det = dot(e1, pv); if (fabsf(det) < 1e-20f) continue;
        float id = 1 / det; V tv = o - p0; float u = dot(tv, pv) * id; if (u < 0 || u > 1) continue; V qv = cross(tv, e1); float v = dot(d, qv) * id; if (v < 0 || u + v > 1) continue; float t = dot(e2, qv) * id;
        if (t > tmin && t < h.t) { h = {t, b.id[i], u, v}; any = true; if (ANY) return true; }
      }
    } else {
      float a = box(b.N[n.a]), c = box(b.N[n.a + 1]);
      if (a < c) { if (c < 1e29f) st[sp++] = n.a + 1; if (a < 1e29f) st[sp++] = n.a; } else { if (a < 1e29f) st[sp++] = n.a; if (c < 1e29f) st[sp++] = n.a + 1; }
    }
  }
  return any;
}
extern "C" void bvh_closest(void *const *hs, int nh, size_t n, const V *o, const V *d, float tmin, float tmax, float *t, int *which, u32 *tri, float *uv) {
  pfor(n, 1024, [&](size_t b, size_t e) { for (size_t i = b; i < e; i++) { float best = tmax; which[i] = -1; t[i] = tmax; for (int k = 0; k < nh; k++) { Hit h; if (trace<false>(*(Bvh *)hs[k], o[i], d[i], tmin, best, h)) { best = h.t; t[i] = h.t; which[i] = k; if (tri) tri[i] = h.tri; if (uv) { uv[i * 2] = h.u; uv[i * 2 + 1] = h.v; } } } } });
}
struct Cam { float yaw, pitch, tanx, tany, turn_a, turn_b, nod, f; };            // f: pixels per radian
struct Eye { float x, y, z; int kind; float w; };                                // kind 0: head moved, 1: the camera of the film, 2: outside
// What can be seen: bit 0 = in the film's own frame, 1 = by turning the head a little (turn_a), 2 = by turning it as far as it goes (turn_b), 3 = from outside. need = wanted texels per metre, side = seen from the front minus from behind.
extern "C" void visible(void *const *hs, int nh, const V *P, const u32 *T, size_t nt, const Eye *E, int ne, const Cam *cam, unsigned char *flag, float *need, float *side) {
  const Cam C = *cam; float hx = atanf(C.tanx), hy = atanf(C.tany); V fw{sinf(C.yaw) * cosf(C.pitch), cosf(C.yaw) * cosf(C.pitch), sinf(C.pitch)}, rt = norm(cross(fw, V{0, 0, 1})), up = cross(rt, fw);
  pfor(nt, 512, [&](size_t b, size_t e) {
    for (size_t i = b; i < e; i++) {
      V p0 = P[T[i * 3]], p1 = P[T[i * 3 + 1]], p2 = P[T[i * 3 + 2]], g = cross(p1 - p0, p2 - p0); float ar = len(g) / 2; if (ar < 1e-14f) continue; V n = g * (.5f / ar);
      int k = min(12, max(0, (int)(sqrtf(ar) / .012f))), ns = 4 + k * k;
      for (int j = 0; j < ne; j++) {
        const Eye &y = E[j]; V eye{y.x, y.y, y.z};
        for (int s = 0; s < ns; s++) {
          float u, v;
          if (s == 0) u = v = 1 / 3.f; else if (s < 4) { u = s == 1 ? .06f : s == 2 ? .88f : .06f; v = s == 3 ? .88f : .06f; }
          else { int a = (s - 4) % k, c = (s - 4) / k; u = (a + .5f) / k; v = (c + .5f) / k; if (u + v > 1) { u = 1 - u; v = 1 - v; } }
          V p = p0 * (1 - u - v) + p1 * u + p2 * v, d = p - eye; float l = len(d); V w = d * (1 / l); int fl = 0; float den = 0; float cs = dot(n, w);                     // cs < 0: the front faces the eye
          if (y.kind == 2) { fl = 8; den = y.w * C.f / l; }
          else {
            float z = dot(w, fw), px = dot(w, rt), py = dot(w, up); if (y.kind == 1 && z > 0 && fabsf(px) < z * C.tanx && fabsf(py) < z * C.tany) fl |= 7, den = C.f / l;
            else { float dy = remainderf(atan2f(w.x, w.y) - C.yaw, 2 * float(M_PI)), dp = asinf(max(-1.f, min(1.f, w.z))) - C.pitch; if (fabsf(dp) > C.nod + hy || fabsf(dy) > C.turn_b + hx) continue; if (fabsf(dy) <= C.turn_a + hx) fl = 6, den = .75f * C.f / l; else fl = 4, den = .45f * C.f / l; }
          }
          float ac = fabsf(cs); den *= sqrtf(max(ac, .2f)); if (ac < .004f) continue;
          if ((flag[i] & fl) == fl && den <= need[i] * 1.02f && s > 0) continue;                // nothing new; the first point is always tested, because it votes for the side
          V o = p + n * (cs > 0 ? -6e-5f : 6e-5f), dd = eye - o; bool hid = false; Hit h; for (int q = 0; q < nh && !hid; q++) hid = trace<true>(*(Bvh *)hs[q], o, dd, 0, .985f, h);
          if (hid) continue;
          flag[i] |= fl; need[i] = max(need[i], den); float vote = y.kind == 2 ? .02f : fl & 1 ? 1.f : .3f; side[(size_t)i * 2 + (cs > 0)] += ac * vote;
        }
      }
    }
  });
}

// ------------------------------------------------------------------------------------------------------------------------- surface
// One object: faces f0 .. f0+nf of the list, W = corners as numbers of welded points. A half edge is face * 3 + side (side k runs from corner k to k+1).
struct Mesh {
  const V *P; const u32 *T, *W; vector<u32> F; vector<int> mate; vector<V> fn, sn; vector<float> fa;                 // mate: half edge on the other side or -1; fn normal, sn smoothed normal, fa area (all by local face number)
  V p(u32 f, int k) const { return P[T[F[f] * 3u + k]]; }
  float el(u32 h) const { return len(p(h / 3, (h % 3 + 1) % 3) - p(h / 3, h % 3)); }
};
static void topology(Mesh &m, float smooth) {
  size_t n = m.F.size(); m.mate.assign(n * 3, -1); m.fn.resize(n); m.fa.resize(n); struct E { u32 a, b, h; }; vector<E> e(n * 3); double el = 0;
  for (u32 f = 0; f < n; f++) { V g = cross(m.p(f, 1) - m.p(f, 0), m.p(f, 2) - m.p(f, 0)); m.fa[f] = max(len(g) / 2, 1e-16f); m.fn[f] = norm(g); for (int k = 0; k < 3; k++) { u32 a = m.W[m.F[f] * 3u + k], b = m.W[m.F[f] * 3u + (k + 1) % 3]; e[f * 3 + k] = {min(a, b), max(a, b), (f * 3 + k) << 1 | (a > b)}; el += m.el(f * 3 + k); } }
  el /= max<size_t>(1, n * 3); sort(e.begin(), e.end(), [](const E &x, const E &y) { return x.a != y.a ? x.a < y.a : x.b != y.b ? x.b < y.b : x.h < y.h; });
  for (size_t i = 0; i < e.size();) { size_t j = i; while (j < e.size() && e[j].a == e[i].a && e[j].b == e[i].b) j++; if (j - i == 2 && e[i].a != e[i].b && ((e[i].h ^ e[i + 1].h) & 1)) { m.mate[e[i].h >> 1] = e[i + 1].h >> 1; m.mate[e[i + 1].h >> 1] = e[i].h >> 1; } i = j; }
  m.sn = m.fn; int it = min(60, (int)(smooth * smooth / (el * el + 1e-14)));                                             // normals averaged over a small neighbourhood: wrinkles and knots do not cut the charts
  vector<V> t(n); for (int i = 0; i < it; i++) { for (u32 f = 0; f < n; f++) { V s = m.sn[f] * m.fa[f]; for (int k = 0; k < 3; k++) { int g = m.mate[f * 3 + k]; if (g >= 0) s = s + m.sn[g / 3] * m.fa[g / 3]; } t[f] = norm(s); } m.sn.swap(t); }
}

// flattening: "as rigid as possible" - every triangle keeps its shape as well as the neighbours allow
struct Flat { vector<u32> f; vector<int> v; vector<float> uv; int nv = 0; float rms = 1e9f, flip = 1, bad = 1, over = 1; };                  // f faces, v 3 local points per face, uv 2 per point
struct Uf { vector<int> p; Uf(int n) : p(n) { iota(p.begin(), p.end(), 0); } int find(int a) { while (p[a] != a) a = p[a] = p[p[a]]; return a; } void join(int a, int b) { a = find(a); b = find(b); if (a != b) p[max(a, b)] = min(a, b); } };
static void points(const Mesh &m, Flat &c, const vector<char> &cut) {                                                    // corners that belong together across all edges that are not cut
  unordered_map<u32, int> at; at.reserve(c.f.size() * 2); for (size_t i = 0; i < c.f.size(); i++) at[c.f[i]] = int(i);
  Uf u(int(c.f.size() * 3)); for (size_t i = 0; i < c.f.size(); i++) for (int k = 0; k < 3; k++) { u32 h = c.f[i] * 3 + k; int g = m.mate[h]; if (g < 0 || cut[h]) continue; auto q = at.find(g / 3); if (q == at.end()) continue; int a = int(i) * 3 + k, b = int(i) * 3 + (k + 1) % 3, d = q->second * 3 + g % 3, e = q->second * 3 + (g % 3 + 1) % 3; u.join(a, e); u.join(b, d); }
  vector<int> id(c.f.size() * 3, -1); c.nv = 0; c.v.resize(c.f.size() * 3); for (size_t i = 0; i < c.v.size(); i++) { int r = u.find(int(i)); if (id[r] < 0) id[r] = c.nv++; c.v[i] = id[r]; }
}
static void measure(const Mesh &m, Flat &c) {
  double A = 0, E = 0, fl = 0, bad = 0;
  for (size_t i = 0; i < c.f.size(); i++) {
    V p0 = m.p(c.f[i], 0), a = m.p(c.f[i], 1) - p0, b = m.p(c.f[i], 2) - p0; float l = len(a); if (l < 1e-9f) continue; float x = dot(a, b) / l, y = len(cross(a, b)) / l; if (y < 1e-9f) continue; float ar = l * y / 2;
    const float *u0 = &c.uv[c.v[i * 3] * 2], *u1 = &c.uv[c.v[i * 3 + 1] * 2], *u2 = &c.uv[c.v[i * 3 + 2] * 2]; float ja = (u1[0] - u0[0]) / l, jc = (u1[1] - u0[1]) / l, jb = ((u2[0] - u0[0]) - ja * x) / y, jd = ((u2[1] - u0[1]) - jc * x) / y;
    float e = (ja + jd) / 2, f = (ja - jd) / 2, g = (jc + jb) / 2, h = (jc - jb) / 2, q = sqrtf(e * e + h * h), r = sqrtf(f * f + g * g), s1 = q + r, s2 = q - r; A += ar; E += ar * min(4.f, (s1 - 1) * (s1 - 1) + (s2 - 1) * (s2 - 1)); if (s2 <= 0) fl += ar; if (s1 > 1.7f || s2 < .55f) bad += ar;
  }
  c.rms = float(sqrt(E / max(A, 1e-20))); c.flip = float(fl / max(A, 1e-20)); c.bad = float(bad / max(A, 1e-20));
}
static void arap(const Mesh &m, Flat &c, int iters, int cgmax = 400, const vector<char> *fix = nullptr) {          // fix: points that must stay where they are
  size_t nf = c.f.size(); int nv = c.nv; vector<array<float, 6>> X(nf); vector<array<double, 3>> ct(nf); vector<vector<int>> dummy;
  for (size_t i = 0; i < nf; i++) {
    V p0 = m.p(c.f[i], 0), a = m.p(c.f[i], 1) - p0, b = m.p(c.f[i], 2) - p0; float l = max(len(a), 1e-9f), x = dot(a, b) / l, y = max(len(cross(a, b)) / l, 1e-9f); X[i] = {0, 0, l, 0, x, y};
    for (int k = 0; k < 3; k++) { int o = (k + 2) % 3; float ax = X[i][k * 2] - X[i][o * 2], ay = X[i][k * 2 + 1] - X[i][o * 2 + 1], bx = X[i][(k + 1) % 3 * 2] - X[i][o * 2], by = X[i][(k + 1) % 3 * 2 + 1] - X[i][o * 2 + 1]; double cr = fabs(double(ax) * by - double(ay) * bx); ct[i][k] = min(50., max(.02, (double(ax) * bx + double(ay) * by) / max(cr, 1e-20))) * .5; }          // side k, opposite corner k+2; obtuse corners keep a small positive weight, so nothing folds over
  }
  vector<int> ptr(nv + 1, 0), idx; vector<double> val, dg(nv, 1e-12);
  { vector<array<int, 2>> e(nf * 3); vector<double> w(nf * 3); for (size_t i = 0; i < nf; i++) for (int k = 0; k < 3; k++) { int a = c.v[i * 3 + k], b = c.v[i * 3 + (k + 1) % 3]; e[i * 3 + k] = {a, b}; w[i * 3 + k] = ct[i][k]; ptr[a + 1]++; ptr[b + 1]++; dg[a] += ct[i][k]; dg[b] += ct[i][k]; }
    for (int i = 0; i < nv; i++) ptr[i + 1] += ptr[i]; idx.resize(ptr[nv]); val.resize(ptr[nv]); vector<int> at(ptr.begin(), ptr.end() - 1); for (size_t i = 0; i < e.size(); i++) { int a = e[i][0], b = e[i][1]; idx[at[a]] = b; val[at[a]++] = w[i]; idx[at[b]] = a; val[at[b]++] = w[i]; } }
  auto mul = [&](const vector<double> &x, vector<double> &y) { for (int i = 0; i < nv; i++) { double s0 = dg[i] * x[i * 2], s1 = dg[i] * x[i * 2 + 1]; for (int j = ptr[i]; j < ptr[i + 1]; j++) { s0 -= val[j] * x[idx[j] * 2]; s1 -= val[j] * x[idx[j] * 2 + 1]; } y[i * 2] = s0; y[i * 2 + 1] = s1; } };
  vector<double> u(nv * 2), b(nv * 2), r(nv * 2), z(nv * 2), p(nv * 2), q(nv * 2); for (int i = 0; i < nv * 2; i++) u[i] = c.uv[i];
  for (int it = 0; it < iters; it++) {
    fill(b.begin(), b.end(), 0.);
    for (size_t i = 0; i < nf; i++) {
      double s00 = 0, s01 = 0, s10 = 0, s11 = 0; int *v = &c.v[i * 3];
      for (int k = 0; k < 3; k++) { int o = (k + 1) % 3; double w = ct[i][k], ux = u[v[k] * 2] - u[v[o] * 2], uy = u[v[k] * 2 + 1] - u[v[o] * 2 + 1], xx = X[i][k * 2] - X[i][o * 2], xy = X[i][k * 2 + 1] - X[i][o * 2 + 1]; s00 += w * ux * xx; s01 += w * ux * xy; s10 += w * uy * xx; s11 += w * uy * xy; }
      double co = s00 + s11, si = s10 - s01, l = sqrt(co * co + si * si); if (l < 1e-30) co = 1, si = 0; else co /= l, si /= l;
      for (int k = 0; k < 3; k++) { int o = (k + 1) % 3; double w = ct[i][k], xx = X[i][k * 2] - X[i][o * 2], xy = X[i][k * 2 + 1] - X[i][o * 2 + 1], rx = w * (co * xx - si * xy), ry = w * (si * xx + co * xy); b[v[k] * 2] += rx; b[v[k] * 2 + 1] += ry; b[v[o] * 2] -= rx; b[v[o] * 2 + 1] -= ry; }
    }
    mul(u, r); double rz = 0, r0 = 0; for (int i = 0; i < nv * 2; i++) { r[i] = fix && (*fix)[i / 2] ? 0 : b[i] - r[i]; z[i] = r[i] / dg[i / 2]; p[i] = z[i]; rz += r[i] * z[i]; r0 += b[i] * b[i] / dg[i / 2]; }
    for (int k = 0; k < cgmax && rz > 1e-9 * r0 && rz > 0; k++) { mul(p, q); if (fix) for (int i = 0; i < nv; i++) if ((*fix)[i]) q[i * 2] = q[i * 2 + 1] = 0; double pq = 0; for (int i = 0; i < nv * 2; i++) pq += p[i] * q[i]; if (pq <= 0) break; double a = rz / pq, rn = 0; for (int i = 0; i < nv * 2; i++) { u[i] += a * p[i]; r[i] -= a * q[i]; z[i] = r[i] / dg[i / 2]; rn += r[i] * z[i]; } double be = rn / rz; rz = rn; for (int i = 0; i < nv * 2; i++) p[i] = z[i] + be * p[i]; }
  }
  for (int i = 0; i < nv * 2; i++) c.uv[i] = float(u[i]);
}
static void flatten_plane(const Mesh &m, Flat &c) {
  V n{0, 0, 0}; for (u32 f : c.f) n = n + m.sn[f] * m.fa[f]; n = norm(n); V a = norm(fabsf(n.z) < .9f ? cross(V{0, 0, 1}, n) : cross(V{1, 0, 0}, n)), b = cross(n, a); c.uv.assign(c.nv * 2, 0);
  for (size_t i = 0; i < c.f.size(); i++) for (int k = 0; k < 3; k++) { V p = m.p(c.f[i], k); c.uv[c.v[i * 3 + k] * 2] = dot(p, a); c.uv[c.v[i * 3 + k] * 2 + 1] = dot(p, b); }
}
static void overlap(Flat &c) {                                                                                         // share of the chart that is covered twice
  float lo[2] = {1e30f, 1e30f}, hi[2] = {-1e30f, -1e30f}; for (int i = 0; i < c.nv; i++) for (int k = 0; k < 2; k++) { lo[k] = min(lo[k], c.uv[i * 2 + k]); hi[k] = max(hi[k], c.uv[i * 2 + k]); }
  float w = max(hi[0] - lo[0], hi[1] - lo[1]); int R = min(384, max(48, (int)sqrtf(float(c.f.size())) * 4)); float s = (R - 2) / max(w, 1e-9f); vector<unsigned char> n(R * R, 0); long once = 0, twice = 0;
  for (size_t i = 0; i < c.f.size(); i++) {
    float x[3], y[3]; for (int k = 0; k < 3; k++) { x[k] = (c.uv[c.v[i * 3 + k] * 2] - lo[0]) * s + .513f; y[k] = (c.uv[c.v[i * 3 + k] * 2 + 1] - lo[1]) * s + .487f; }
    float ar = (x[1] - x[0]) * (y[2] - y[0]) - (x[2] - x[0]) * (y[1] - y[0]); if (fabsf(ar) < 1e-9f) continue; float sg = ar > 0 ? 1 : -1;
    int x0 = max(0, (int)floorf(min({x[0], x[1], x[2]}))), x1 = min(R - 1, (int)ceilf(max({x[0], x[1], x[2]}))), y0 = max(0, (int)floorf(min({y[0], y[1], y[2]}))), y1 = min(R - 1, (int)ceilf(max({y[0], y[1], y[2]})));
    for (int j = y0; j <= y1; j++) for (int k = x0; k <= x1; k++) { bool in = true; for (int e = 0; e < 3 && in; e++) { int g = (e + 1) % 3; in = sg * ((x[g] - x[e]) * (j - y[e]) - (k - x[e]) * (y[g] - y[e])) > 0; } if (in && n[j * R + k] < 3) { if (n[j * R + k]++ == 0) once++; else if (n[j * R + k] == 2) twice++; } }
  }
  c.over = once ? float(twice) / once : 0;
}

// cutting into charts: neighbouring pieces grow together, the flattest and most compact pairs first
struct Piece { V n{0, 0, 0}, ax{0, 0, 1}; float a = 0, per = 0, cone = 0; vector<pair<u32, array<float, 2>>> nb; u32 stamp = 0; int up = -1; };          // nb: neighbour, shared length, shared sharp length
static void grow(Mesh &m, vector<int> &lab, float maxcone, float maxdev, float kc) {
  size_t n = m.F.size(); vector<Piece> c(n); struct Q { float k; u32 a, b, sa, sb; bool operator<(const Q &o) const { return k > o.k; } }; priority_queue<Q> q;
  for (u32 f = 0; f < n; f++) { Piece &x = c[f]; x.n = m.sn[f] * m.fa[f]; x.ax = m.sn[f]; x.a = m.fa[f]; for (int k = 0; k < 3; k++) { float l = m.el(f * 3 + k); x.per += l; int g = m.mate[f * 3 + k]; if (g < 0) continue; float sh = dot(m.fn[f], m.fn[g / 3]) < .64f ? l : 0; bool have = false; for (auto &y : x.nb) if (y.first == u32(g / 3)) { y.second[0] += l; y.second[1] += sh; have = true; } if (!have) x.nb.push_back({u32(g / 3), {l, sh}}); } }
  auto cost = [&](u32 a, u32 b, const array<float, 2> &s, V *ax, float *co) {
    Piece &x = c[a], &y = c[b]; V n = x.n + y.n; float A = x.a + y.a, dev = 1 - len(n) / A, per = x.per + y.per - 2 * s[0], cmp = per * per / (12.566f * A); V u = norm(n); auto ang = [](V p, V q) { return acosf(max(-1.f, min(1.f, dot(p, q)))); };
    float cn = max(ang(u, x.ax) + x.cone, ang(u, y.ax) + y.cone); if (cn > maxcone || dev > maxdev) return 1e9f; if (ax) *ax = u, *co = cn; return dev + kc * min(cmp, 60.f) + .30f * s[1] / max(s[0], 1e-12f);
  };
  auto push = [&](u32 a, u32 b, const array<float, 2> &s) { float k = cost(a, b, s, nullptr, nullptr); if (k < 1e8f) q.push({k, a, b, c[a].stamp, c[b].stamp}); };
  for (u32 f = 0; f < n; f++) for (auto &y : c[f].nb) if (f < y.first) push(f, y.first, y.second);
  while (!q.empty()) {
    Q t = q.top(); q.pop(); if (c[t.a].up >= 0 || c[t.b].up >= 0 || c[t.a].stamp != t.sa || c[t.b].stamp != t.sb) continue; u32 a = t.a, b = t.b; if (c[a].nb.size() < c[b].nb.size()) swap(a, b); Piece &x = c[a], &y = c[b]; array<float, 2> s{0, 0}; for (auto &z : x.nb) if (z.first == b) s = z.second;
    V ax; float co; if (cost(a, b, s, &ax, &co) > 1e8f) continue; x.n = x.n + y.n; x.a += y.a; x.per += y.per - 2 * s[0]; x.ax = ax; x.cone = co; x.stamp++; y.up = a; vector<pair<u32, array<float, 2>>> nb; for (auto &z : x.nb) if (z.first != b) nb.push_back(z);
    unordered_map<u32, int> at; bool big = nb.size() * y.nb.size() > 400; if (big) for (size_t i = 0; i < nb.size(); i++) at[nb[i].first] = int(i);
    for (auto &z : y.nb) { if (z.first == a) continue; int i = -1; if (big) { auto w = at.find(z.first); if (w != at.end()) i = w->second; } else for (size_t j = 0; j < nb.size(); j++) if (nb[j].first == z.first) { i = int(j); break; } if (i >= 0) { nb[i].second[0] += z.second[0]; nb[i].second[1] += z.second[1]; } else nb.push_back(z);
      auto &o = c[z.first].nb; int ia = -1, ib = -1; for (size_t j = 0; j < o.size(); j++) { if (o[j].first == a) ia = int(j); if (o[j].first == b) ib = int(j); } if (ia >= 0 && ib >= 0) { o[ia].second[0] += o[ib].second[0]; o[ia].second[1] += o[ib].second[1]; o.erase(o.begin() + ib); } else if (ib >= 0) o[ib].first = a; }
    x.nb.swap(nb); y.nb.clear(); y.nb.shrink_to_fit(); for (auto &z : x.nb) push(a, z.first, z.second);
  }
  lab.assign(n, -1); vector<int> id(n, -1); int k = 0; for (u32 f = 0; f < n; f++) { u32 r = f; while (c[r].up >= 0) r = c[r].up; for (u32 g = f; c[g].up >= 0;) { u32 h = c[g].up; c[g].up = int(r); g = h; if (g == r) break; } if (id[r] < 0) id[r] = k++; lab[f] = id[r]; }
}

static void tidy(const Mesh &m, vector<int> &lab, float maxcone) {                                                       // straightens the borders between the pieces, then numbers the connected pieces again
  size_t n = lab.size(); int k = n ? *max_element(lab.begin(), lab.end()) + 1 : 0; vector<V> nn(k, V{0, 0, 0}); for (u32 f = 0; f < n; f++) nn[lab[f]] = nn[lab[f]] + m.sn[f] * m.fa[f]; for (auto &x : nn) x = norm(x); float lim = cosf(min(maxcone, 1.4f));
  for (int it = 0; it < 12; it++) {
    size_t moved = 0;
    for (u32 f = 0; f < n; f++) {
      int l[3]; float e[3], own = 0; for (int i = 0; i < 3; i++) { int g = m.mate[f * 3 + i]; l[i] = g < 0 ? -1 : lab[g / 3]; e[i] = m.el(f * 3 + i); if (l[i] == lab[f]) own += e[i]; }
      int best = -1; float bl = own * 1.0001f; for (int i = 0; i < 3; i++) { if (l[i] < 0 || l[i] == lab[f]) continue; float q = 0; for (int j = 0; j < 3; j++) if (l[j] == l[i]) q += e[j]; if (q > bl && dot(nn[l[i]], m.sn[f]) > lim) { bl = q; best = l[i]; } }
      if (best >= 0) { lab[f] = best; moved++; }
    }
    if (!moved) break;
  }
  vector<int> nl(n, -1); int c = 0; vector<u32> st; for (u32 s = 0; s < n; s++) { if (nl[s] >= 0) continue; nl[s] = c; st.push_back(s); while (!st.empty()) { u32 f = st.back(); st.pop_back(); for (int i = 0; i < 3; i++) { int g = m.mate[f * 3 + i]; if (g >= 0 && nl[g / 3] < 0 && lab[g / 3] == lab[f]) { nl[g / 3] = c; st.push_back(g / 3); } } } c++; }
  lab.swap(nl);
}

// A chart while pieces are being joined. Points are local: a point on a cut appears once per side.
struct Chart { vector<u32> f; vector<int> v; vector<float> uv; float area = 0, per = 0, dens = 0, cost = 0; int stamp = 0; bool dead = false; vector<int> nb; vector<array<float, 2>> hull; int np() const { return int(uv.size() / 2); } };
static vector<array<float, 2>> hull_of(vector<array<float, 2>> p) {
  sort(p.begin(), p.end()); p.erase(unique(p.begin(), p.end()), p.end()); int n = int(p.size()), k = 0; if (n < 3) return p; vector<array<float, 2>> h(2 * n); auto cr = [](array<float, 2> o, array<float, 2> a, array<float, 2> b) { return (double(a[0]) - o[0]) * (double(b[1]) - o[1]) - (double(a[1]) - o[1]) * (double(b[0]) - o[0]); };
  for (int i = 0; i < n; i++) { while (k >= 2 && cr(h[k - 2], h[k - 1], p[i]) <= 0) k--; h[k++] = p[i]; } for (int i = n - 2, t = k + 1; i >= 0; i--) { while (k >= t && cr(h[k - 2], h[k - 1], p[i]) <= 0) k--; h[k++] = p[i]; } h.resize(k - 1); return h;
}
static void box_of(const vector<array<float, 2>> &h, float &w, float &t) {                                               // sides of the smallest box around a convex outline
  w = t = 0; double best = 1e30; size_t n = h.size(); if (n == 2) { w = hypotf(h[1][0] - h[0][0], h[1][1] - h[0][1]); return; }
  for (size_t i = 0; i < n; i++) { auto a = h[i], b = h[(i + 1) % n]; float x = b[0] - a[0], y = b[1] - a[1], l = hypotf(x, y); if (l < 1e-12f) continue; x /= l; y /= l; float lo = 1e30f, hi = -1e30f, up = 0; for (auto &p : h) { float u = p[0] * x + p[1] * y, v = -(p[0] - a[0]) * y + (p[1] - a[1]) * x; lo = min(lo, u); hi = max(hi, u); up = max(up, v); } if (double(hi - lo) * up < best) { best = double(hi - lo) * up; w = hi - lo; t = up; } }
}
static float space(float w, float h, float area, float per, float D, float gap) { w *= D; h *= D; area *= D * D; per *= D; return .5f * (w + gap) * (h + gap) + .5f * (area + .5f * per * gap + .8f * gap * gap); }          // texels that a chart takes in the atlas

struct Opt { float smooth, cone, dev, kc; int iters, mode; float gap, strict, side; };                          // side: longest chart in texels
struct Joiner {
  Mesh &m; const Opt &O; const float *want; vector<Chart> C; vector<int> lab; vector<char> cut;                       // want: texels per metre by local face
  Joiner(Mesh &m, const Opt &O, const float *w) : m(m), O(O), want(w), cut(m.F.size() * 3, 0) {}
  void finish(Chart &c) {
    c.area = 0; float d = 0; for (u32 f : c.f) { c.area += m.fa[f]; d += m.fa[f] * want[f]; } c.dens = d / c.area; c.per = 0; for (size_t i = 0; i < c.f.size(); i++) for (int k = 0; k < 3; k++) { u32 h = c.f[i] * 3 + k; int g = m.mate[h]; if (g < 0 || cut[h] || lab[g / 3] != lab[c.f[i]]) c.per += m.el(h); }
    vector<array<float, 2>> p(c.np()); for (int i = 0; i < c.np(); i++) p[i] = {c.uv[i * 2], c.uv[i * 2 + 1]}; c.hull = hull_of(std::move(p)); float w, h; box_of(c.hull, w, h); c.cost = space(w, h, c.area, c.per, c.dens, O.gap);
  }
  // The longest unbroken stretch of border that b shares with a: pairs (half edge of b, half edge of a)
  vector<array<u32, 2>> path(int a, int b, float &length, float &sharp, const vector<int> &ia, const vector<int> &ib) {
    vector<array<u32, 2>> e; for (u32 f : C[b].f) for (int k = 0; k < 3; k++) { int g = m.mate[f * 3 + k]; if (g >= 0 && lab[g / 3] == a) e.push_back({f * 3 + k, u32(g)}); }
    int n = int(e.size()); Uf u(n); map<pair<int, int>, int> at; auto pt = [&](const Chart &c, int i, int k) { return c.v[i * 3 + k]; };
    for (int i = 0; i < n; i++) { int fb = ib[e[i][0] / 3], kb = e[i][0] % 3, fa = ia[e[i][1] / 3], ka = e[i][1] % 3; pair<int, int> x{pt(C[b], fb, kb), pt(C[a], fa, (ka + 1) % 3)}, y{pt(C[b], fb, (kb + 1) % 3), pt(C[a], fa, ka)}; for (auto &z : {x, y}) { auto q = at.find(z); if (q == at.end()) at[z] = i; else u.join(q->second, i); } }
    vector<float> l(n, 0), s(n, 0); for (int i = 0; i < n; i++) { float w = m.el(e[i][0]); int r = u.find(i); l[r] += w; if (dot(m.fn[e[i][0] / 3], m.fn[e[i][1] / 3]) < .55f) s[r] += w; } int r = int(max_element(l.begin(), l.end()) - l.begin()); vector<array<u32, 2>> o; for (int i = 0; i < n; i++) if (u.find(i) == r) o.push_back(e[i]); length = n ? l[r] : 0; sharp = n ? s[r] : 0; return o;
  }
  vector<int> ix;                                                                                                       // place of a face inside its chart
  // rigid movement of b that brings the shared border onto a: (cos, sin, x, y)
  array<float, 4> fit(const Chart &A, const Chart &B, const vector<array<u32, 2>> &e) {
    double ax = 0, ay = 0, bx = 0, by = 0, w = 0; auto go = [&](auto f) { for (auto &x : e) for (int s = 0; s < 2; s++) { const float *p = &B.uv[B.v[ix[x[0] / 3] * 3 + (x[0] % 3 + s) % 3] * 2], *q = &A.uv[A.v[ix[x[1] / 3] * 3 + (x[1] % 3 + 1 - s) % 3] * 2]; f(p, q, double(m.el(x[0]))); } };
    go([&](const float *p, const float *q, double l) { bx += p[0] * l; by += p[1] * l; ax += q[0] * l; ay += q[1] * l; w += l; }); w = max(w, 1e-20); bx /= w; by /= w; ax /= w; ay /= w; double c = 0, s = 0; go([&](const float *p, const float *q, double l) { double px = p[0] - bx, py = p[1] - by, qx = q[0] - ax, qy = q[1] - ay; c += l * (px * qx + py * qy); s += l * (px * qy - py * qx); });
    double r = sqrt(c * c + s * s); if (r < 1e-30) c = 1, s = 0; else c /= r, s /= r; return {float(c), float(s), float(ax - (c * bx - s * by)), float(ay - (s * bx + c * by))};
  }
  struct Cand { float gain; int a, b, sa, sb; bool operator<(const Cand &o) const { return gain < o.gain; } }; priority_queue<Cand> q;
  void rate(int a, int b) {
    if (a == b || C[a].dead || C[b].dead) return; if (C[a].f.size() < C[b].f.size()) swap(a, b); Chart &A = C[a], &B = C[b]; float l, s; auto e = path(a, b, l, s, ix, ix); if (e.empty()) return; float D = max(A.dens, B.dens); if (B.area < .1f * A.area) D = max(A.dens, min(B.dens, A.dens * 1.15f)); if (max(A.dens, B.dens) > 1.9f * min(A.dens, B.dens)) return;
    if (s > .3f * l && s * D > 14 && min(A.area, B.area) * D * D > 90) return;                                         // sharp edges stay seams, except on parts of a few texels
    auto t = fit(A, B, e); vector<array<float, 2>> h = A.hull; for (auto &p : B.hull) h.push_back({t[0] * p[0] - t[1] * p[1] + t[2], t[1] * p[0] + t[0] * p[1] + t[3]}); float w, z; box_of(hull_of(std::move(h)), w, z);
    if (max(w, z) * D > O.side) return;
    float g = A.cost + B.cost - space(w, z, A.area + B.area, A.per + B.per - 2 * l, D, O.gap) + .15f * l * D * O.gap; if (g > 0) q.push({g / (1 + .02f * min(A.cost, B.cost)) + 1e-3f * l * D, a, b, A.stamp, B.stamp});
  }
  bool join(int a, int b) {
    Chart &A = C[a], &B = C[b]; float l, s; auto e = path(a, b, l, s, ix, ix); if (e.empty()) return false; auto t = fit(A, B, e); int na = A.np(), nbp = B.np(); vector<int> to(nbp, -1);
    for (auto &x : e) for (int k = 0; k < 2; k++) { int p = B.v[ix[x[0] / 3] * 3 + (x[0] % 3 + k) % 3], r = A.v[ix[x[1] / 3] * 3 + (x[1] % 3 + 1 - k) % 3]; if (to[p] >= 0 && to[p] != r) return false; to[p] = r; }
    { unordered_map<int, int> seen; for (int i = 0; i < nbp; i++) if (to[i] >= 0) { if (!seen.emplace(to[i], i).second) return false; } }
    int n = na; for (int i = 0; i < nbp; i++) if (to[i] < 0) to[i] = n++; float D = max(A.dens, B.dens), tx = (A.area + B.area) * D * D, k = min(1.f, max(0.f, (log2f(max(tx, 1.f)) - 7) / 6)); k = O.strict > 0 ? max(k, O.strict) : k; float maxrms = .34f - .23f * k, maxbad = .30f - .27f * k, maxflip = .03f - .025f * k;
    bool part = A.f.size() > 4000 && A.f.size() > 6 * B.f.size(); Flat c; vector<char> fix;
    if (part) {                                                                                                         // a stays as it is, b bends
      c.f = B.f; c.v = B.v; c.nv = nbp; c.uv.resize(nbp * 2); fix.assign(nbp, 0); for (int i = 0; i < nbp; i++) if (to[i] < na) { c.uv[i * 2] = A.uv[to[i] * 2]; c.uv[i * 2 + 1] = A.uv[to[i] * 2 + 1]; fix[i] = 1; } else { float x = B.uv[i * 2], y = B.uv[i * 2 + 1]; c.uv[i * 2] = t[0] * x - t[1] * y + t[2]; c.uv[i * 2 + 1] = t[1] * x + t[0] * y + t[3]; }
      arap(m, c, 6, 80, &fix); measure(m, c); if (c.rms > maxrms || c.bad > maxbad || c.flip > maxflip) return false;
      float lo[2] = {1e30f, 1e30f}, hi[2] = {-1e30f, -1e30f}; for (int i = 0; i < nbp; i++) for (int d = 0; d < 2; d++) { lo[d] = min(lo[d], c.uv[i * 2 + d]); hi[d] = max(hi[d], c.uv[i * 2 + d]); } float w = max(hi[0] - lo[0], hi[1] - lo[1]); int R = min(256, max(24, int(w / sqrtf(B.area / 500)))); float sc = (R - 2) / max(w, 1e-12f); vector<unsigned char> g(R * R, 0); long both = 0, self = 0, all = 0;
      auto draw = [&](const float *u0, const float *u1, const float *u2, int bit) { float x[3] = {(u0[0] - lo[0]) * sc + .513f, (u1[0] - lo[0]) * sc + .513f, (u2[0] - lo[0]) * sc + .513f}, y[3] = {(u0[1] - lo[1]) * sc + .487f, (u1[1] - lo[1]) * sc + .487f, (u2[1] - lo[1]) * sc + .487f}; float mx = min({x[0], x[1], x[2]}), Mx = max({x[0], x[1], x[2]}), my = min({y[0], y[1], y[2]}), My = max({y[0], y[1], y[2]}); if (Mx < 0 || My < 0 || mx > R || my > R) return; float ar = (x[1] - x[0]) * (y[2] - y[0]) - (x[2] - x[0]) * (y[1] - y[0]); if (fabsf(ar) < 1e-9f) return; float sg = ar > 0 ? 1 : -1;
        for (int j = max(0, (int)my); j <= min(R - 1, (int)My + 1); j++) for (int i = max(0, (int)mx); i <= min(R - 1, (int)Mx + 1); i++) { bool in = true; for (int q = 0; q < 3 && in; q++) { int h = (q + 1) % 3; in = sg * ((x[h] - x[q]) * (j - y[q]) - (i - x[q]) * (y[h] - y[q])) > 0; } if (!in) continue; auto &p = g[j * R + i]; if (bit == 1) { if (p & 1) self++; else all++; p |= 1; } else if ((p & 3) == 1) { p |= 2; both++; } } };
      for (size_t i = 0; i < c.f.size(); i++) draw(&c.uv[c.v[i * 3] * 2], &c.uv[c.v[i * 3 + 1] * 2], &c.uv[c.v[i * 3 + 2] * 2], 1); for (size_t i = 0; i < A.f.size(); i++) draw(&A.uv[A.v[i * 3] * 2], &A.uv[A.v[i * 3 + 1] * 2], &A.uv[A.v[i * 3 + 2] * 2], 2);
      if (both + self > max(1.f, .01f * all)) return false; A.uv.resize(n * 2); for (int i = 0; i < nbp; i++) if (to[i] >= na) { A.uv[to[i] * 2] = c.uv[i * 2]; A.uv[to[i] * 2 + 1] = c.uv[i * 2 + 1]; }
    } else {
      c.f = A.f; c.f.insert(c.f.end(), B.f.begin(), B.f.end()); c.v = A.v; for (int x : B.v) c.v.push_back(to[x]); c.nv = n; c.uv = A.uv; c.uv.resize(n * 2); for (int i = 0; i < nbp; i++) if (to[i] >= na) { float x = B.uv[i * 2], y = B.uv[i * 2 + 1]; c.uv[to[i] * 2] = t[0] * x - t[1] * y + t[2]; c.uv[to[i] * 2 + 1] = t[1] * x + t[0] * y + t[3]; }
      arap(m, c, c.f.size() > 20000 ? 5 : 10, 150); measure(m, c); if (c.rms > maxrms || c.bad > maxbad || c.flip > maxflip) return false; overlap(c); if (c.over > .008f) return false; vector<array<float, 2>> p(n); for (int i = 0; i < n; i++) p[i] = {c.uv[i * 2], c.uv[i * 2 + 1]}; float w, z; box_of(hull_of(std::move(p)), w, z); if (max(w, z) * D > O.side * 1.03f || space(w, z, A.area + B.area, A.per + B.per - 2 * l, D, O.gap) > 1.06f * (A.cost + B.cost)) return false; A.uv = c.uv; A.stamp++;
    }
    for (auto &x : e) cut[x[0]] = cut[x[1]] = 2; for (u32 f : B.f) for (int k = 0; k < 3; k++) { int g = m.mate[f * 3 + k]; if (g >= 0 && lab[g / 3] == a) { u32 h = f * 3 + k; if (cut[h] == 2) cut[h] = cut[g] = 0; else cut[h] = cut[g] = 1; } }
    int base = int(A.f.size()); A.f.insert(A.f.end(), B.f.begin(), B.f.end()); for (int x : B.v) A.v.push_back(to[x]); for (size_t i = 0; i < B.f.size(); i++) { lab[B.f[i]] = a; ix[B.f[i]] = base + int(i); } B.dead = true; B.stamp++;
    vector<int> nn; for (int x : B.nb) if (!C[x].dead && x != a) nn.push_back(x); if (part) { float ar = A.area + B.area; A.dens = max(A.dens, min(B.dens, A.dens * 1.02f)); A.area = ar; A.per += B.per - 2 * l; for (int i = 0; i < nbp; i++) if (to[i] >= na) A.hull.push_back({A.uv[to[i] * 2], A.uv[to[i] * 2 + 1]}); A.hull = hull_of(A.hull); float w, z; box_of(A.hull, w, z); A.cost = space(w, z, A.area, A.per, A.dens, O.gap); }
    else { float d = max(A.dens, B.area > .1f * A.area ? B.dens : 0.f); finish(A); A.dens = max(A.dens, d); for (int x : A.nb) if (!C[x].dead && x != b) nn.push_back(x); }
    sort(nn.begin(), nn.end()); nn.erase(unique(nn.begin(), nn.end()), nn.end()); for (int x : nn) { C[x].nb.push_back(a); rate(a, x); } A.nb.insert(A.nb.end(), nn.begin(), nn.end()); sort(A.nb.begin(), A.nb.end()); A.nb.erase(unique(A.nb.begin(), A.nb.end()), A.nb.end());
    vector<u32>().swap(B.f); vector<int>().swap(B.v); vector<float>().swap(B.uv); return true;
  }
  void split(const vector<u32> &fs, float cone, float dev, int depth, vector<vector<u32>> &out) {                       // a piece that cannot be laid flat is cut again with a smaller opening angle
    Mesh s; s.P = m.P; s.T = m.T; s.W = m.W; for (u32 f : fs) s.F.push_back(m.F[f]); topology(s, O.smooth); vector<int> l; grow(s, l, cone, dev, O.kc); tidy(s, l, cone); int k = l.empty() ? 0 : *max_element(l.begin(), l.end()) + 1; vector<vector<u32>> g(k); for (size_t i = 0; i < l.size(); i++) g[l[i]].push_back(fs[i]);
    for (auto &x : g) { if (depth < 4 && x.size() > 1) { Flat c; c.f = x; vector<char> no(cut.size(), 0); points(m, c, no); flatten_plane(m, c); arap(m, c, O.iters); measure(m, c); overlap(c); if (c.flip > .01f || c.over > .01f || c.rms > .22f) { split(x, cone * .6f, dev * .5f, depth + 1, out); continue; } } out.push_back(x); }
  }
  void run() {
    size_t n = m.F.size(); vector<u32> all(n); iota(all.begin(), all.end(), 0); vector<int> l; grow(m, l, O.cone, O.dev, O.kc); tidy(m, l, O.cone); int k = n ? *max_element(l.begin(), l.end()) + 1 : 0; vector<vector<u32>> g(k), P; for (u32 f = 0; f < n; f++) g[l[f]].push_back(f);
    for (auto &x : g) { Flat c; c.f = x; points(m, c, cut); flatten_plane(m, c); arap(m, c, O.iters); measure(m, c); overlap(c); if (x.size() > 1 && (c.flip > .01f || c.over > .01f || c.rms > .22f)) split(x, O.cone * .6f, O.dev * .5f, 1, P); else P.push_back(x); }
    lab.assign(n, 0); ix.assign(n, 0); C.resize(P.size()); for (size_t i = 0; i < P.size(); i++) for (size_t j = 0; j < P[i].size(); j++) lab[P[i][j]] = int(i), ix[P[i][j]] = int(j);
    for (size_t i = 0; i < P.size(); i++) { Flat c; c.f = P[i]; points(m, c, cut); flatten_plane(m, c); arap(m, c, O.iters); C[i].f = c.f; C[i].v = c.v; C[i].uv = c.uv; finish(C[i]); for (u32 f : c.f) for (int e = 0; e < 3; e++) { int x = m.mate[f * 3 + e]; if (x >= 0 && lab[x / 3] != int(i)) C[i].nb.push_back(lab[x / 3]); } sort(C[i].nb.begin(), C[i].nb.end()); C[i].nb.erase(unique(C[i].nb.begin(), C[i].nb.end()), C[i].nb.end()); }
    if (O.mode) { for (size_t i = 0; i < C.size(); i++) for (int x : C[i].nb) if (x > int(i)) rate(int(i), x); while (!q.empty()) { Cand t = q.top(); q.pop(); if (C[t.a].dead || C[t.b].dead || C[t.a].stamp != t.sa || C[t.b].stamp != t.sb) continue; join(t.a, t.b); } }
  }
};
// Cuts faces [0,n) (grouped by object: obj[i] ascending) into charts and flattens them. want: texels per metre. Out: chart number per face, uv (metres) per corner, statistics.
extern "C" int charts(const V *P, const u32 *T, const u32 *W, const u32 *obj, const u32 *face, const float *want, size_t n, const Opt *opts, int *chart, float *uv, float *stat, int maxstat) {
  vector<size_t> st; for (size_t i = 0; i < n; i++) if (!i || obj[i] != obj[i - 1]) st.push_back(i); st.push_back(n); size_t no = st.size() - 1; vector<vector<Flat>> R(no); vector<size_t> ord(no); iota(ord.begin(), ord.end(), 0); sort(ord.begin(), ord.end(), [&](size_t a, size_t b) { return st[a + 1] - st[a] > st[b + 1] - st[b]; });
  pfor(no, 1, [&](size_t b, size_t e) {
    for (size_t q = b; q < e; q++) {
      size_t o = ord[q]; const Opt &O = opts[o]; Mesh m; m.P = P; m.T = T; m.W = W; m.F.assign(face + st[o], face + st[o + 1]); topology(m, O.smooth); Joiner J(m, O, want + st[o]); J.run();
      for (auto &x : J.C) { if (x.dead) continue; Flat c; c.f = x.f; c.v = x.v; c.uv = x.uv; c.nv = x.np(); measure(m, c); overlap(c); if (O.mode) { Flat d = c; arap(m, d, 6, 300); measure(m, d); overlap(d); if (d.rms <= c.rms * 1.02f && d.flip <= c.flip + .001f && d.over <= max(c.over, .002f)) c = std::move(d); } for (u32 &f : c.f) f = m.F[f]; R[o].push_back(std::move(c)); }
    }
  });
  int k = 0; size_t top = 0; for (size_t i = 0; i < n; i++) top = max<size_t>(top, face[i]); vector<u32> pos(top + 1); for (size_t i = 0; i < n; i++) pos[face[i]] = u32(i);
  for (auto &r : R) for (auto &c : r) { for (size_t i = 0; i < c.f.size(); i++) { u32 j = pos[c.f[i]]; chart[j] = k; for (int e = 0; e < 3; e++) for (int d = 0; d < 2; d++) uv[j * 6 + e * 2 + d] = c.uv[c.v[i * 3 + e] * 2 + d]; } if (k < maxstat) { float *s = stat + k * 4; s[0] = c.rms; s[1] = c.flip; s[2] = c.bad; s[3] = c.over; } k++; }
  return k;
}

// ------------------------------------------------------------------------------------------------------------------------- packing
// Charts (triangles in texels, grouped: first[c] .. first[c+1]) into a W x W atlas; cell = texels per cell of the search grid, gap = free cells around every chart. Out: per chart x, y (texels) and quarter turns. Returns the used height in texels.
struct Shape { int w = 0, h = 0; vector<vector<array<int, 2>>> run; vector<vector<array<int, 2>>> body; int widest = 0, wrow = 0; };
static void shape(const float *t, size_t nt, int rot, float cell, int gap, Shape &s, float *org) {
  auto X = [&](size_t i, float &x, float &y) { float a = t[i * 2], b = t[i * 2 + 1]; if (rot == 0) x = a, y = b; else if (rot == 1) x = -b, y = a; else if (rot == 2) x = -a, y = -b; else x = b, y = -a; };
  float lx = 1e30f, ly = 1e30f, hx = -1e30f, hy = -1e30f; for (size_t i = 0; i < nt * 3; i++) { float x, y; X(i, x, y); lx = min(lx, x); ly = min(ly, y); hx = max(hx, x); hy = max(hy, y); }
  org[0] = lx; org[1] = ly; int w = int((hx - lx) / cell) + 1, h = int((hy - ly) / cell) + 1, w2 = w + 2 * gap, h2 = h + 2 * gap; vector<unsigned char> g(w * h, 0), d(w2 * h2, 0);
  for (size_t i = 0; i < nt; i++) {
    float x[3], y[3]; for (int k = 0; k < 3; k++) { X(i * 3 + k, x[k], y[k]); x[k] = (x[k] - lx) / cell; y[k] = (y[k] - ly) / cell; } float ar = (x[1] - x[0]) * (y[2] - y[0]) - (x[2] - x[0]) * (y[1] - y[0]), sg = ar >= 0 ? 1 : -1;
    int x0 = max(0, (int)min({x[0], x[1], x[2]})), x1 = min(w - 1, (int)max({x[0], x[1], x[2]})), y0 = max(0, (int)min({y[0], y[1], y[2]})), y1 = min(h - 1, (int)max({y[0], y[1], y[2]}));
    for (int j = y0; j <= y1; j++) for (int k = x0; k <= x1; k++) { if (g[j * w + k]) continue; bool in = true; if (x1 > x0 && y1 > y0) for (int e = 0; e < 3 && in; e++) { int f = (e + 1) % 3; float ex = sg * (x[f] - x[e]), ey = sg * (y[f] - y[e]), v = ex * (j + .5f - y[e]) - (k + .5f - x[e]) * ey; in = v + .5f * (fabsf(ex) + fabsf(ey)) >= 0; } if (in) g[j * w + k] = 1; }      // every cell that the triangle touches
  }
  vector<unsigned char> r(w2 * h, 0); for (int j = 0; j < h; j++) for (int k = 0; k < w; k++) if (g[j * w + k]) memset(&r[j * w2 + k], 1, 2 * gap + 1);
  for (int j = 0; j < h; j++) for (int q = 0; q <= 2 * gap; q++) for (int k = 0; k < w2; k++) d[(j + q) * w2 + k] |= r[j * w2 + k];
  s.w = w2; s.h = h2; s.run.assign(h2, {}); s.body.assign(h, {}); s.widest = 0;
  for (int j = 0; j < h2; j++) for (int k = 0; k < w2;) { if (!d[j * w2 + k]) { k++; continue; } int a = k; while (k < w2 && d[j * w2 + k]) k++; s.run[j].push_back({a, k - a}); if (k - a > s.widest) s.widest = k - a, s.wrow = j; }
  for (int j = 0; j < h; j++) for (int k = 0; k < w;) { if (!g[j * w + k]) { k++; continue; } int a = k; while (k < w && g[j * w + k]) k++; s.body[j].push_back({a, k - a}); }
}
extern "C" float pack(const float *tri, const u64 *first, int nc, int W, float cell, int gap, int maxh, float *out) {
  int G = int(W / cell), Q = (G + 2 * gap + 63) / 64 + 1, H = int(maxh / cell); vector<u64> occ(size_t(H + 2 * gap) * Q, 0); vector<int> room(H + 2 * gap, G + 2 * gap), od(nc); vector<float> key(nc); iota(od.begin(), od.end(), 0);
  // the grid has a frame of `gap` cells, so charts may touch the border of the atlas with their free zone
  for (int c = 0; c < nc; c++) { float lx = 1e30f, ly = 1e30f, hx = -1e30f, hy = -1e30f; for (u64 i = first[c] * 3; i < first[c + 1] * 3; i++) { lx = min(lx, tri[i * 2]); hx = max(hx, tri[i * 2]); ly = min(ly, tri[i * 2 + 1]); hy = max(hy, tri[i * 2 + 1]); } key[c] = max(hx - lx, hy - ly) + .4f * min(hx - lx, hy - ly); if (key[c] < 90) key[c] = ceilf(key[c] / 6) * 6; }                 // small ones: classes of size, inside a class neighbours on the car stay neighbours in the atlas
  stable_sort(od.begin(), od.end(), [&](int a, int b) { return key[a] > key[b]; }); int used = 0; map<pair<int, int>, int> begin;                        // begin: small shapes of the same size start where the last one was placed
  for (int c : od) {
    Shape S[4]; float org[4][2]; struct Res { int x = -1, y = 1 << 30; } best[4]; int nr = 4;
    auto job = [&](int r) {
      shape(tri + first[c] * 6, first[c + 1] - first[c], r, cell, gap, S[r], org[r]); const Shape &s = S[r]; int GW = G + 2 * gap; if (s.w > GW) return; vector<u64> bl(Q), dl(Q), tm(Q);
      int y0 = 0; if (s.w < 40 && s.h < 40) { auto q = begin.find({s.w, s.h}); if (q != begin.end()) y0 = q->second; }
      for (int y = y0; y + s.h <= H + 2 * gap; y++) {
        if (room[y + s.wrow] < s.widest) continue; fill(bl.begin(), bl.end(), 0); bool full = false; int last = GW - s.w;
        for (int jj = 0; jj < s.h && !full; jj++) {
          int j = (s.wrow + jj) % s.h; const u64 *o = &occ[size_t(y + j) * Q];
          for (auto &rn : s.run[j]) {
            memcpy(dl.data(), o, Q * 8); int L = rn[1], have = 1; auto shr = [&](const u64 *a, u64 *b, int k) { int ws = k >> 6, bs = k & 63; for (int i = 0; i < Q; i++) { u64 lo = i + ws < Q ? a[i + ws] : 0, hi = i + ws + 1 < Q ? a[i + ws + 1] : 0; b[i] = bs ? (lo >> bs) | (hi << (64 - bs)) : lo; } };
            while (have < L) { int k = min(have, L - have); shr(dl.data(), tm.data(), k); for (int i = 0; i < Q; i++) dl[i] |= tm[i]; have += k; } if (rn[0]) { shr(dl.data(), tm.data(), rn[0]); for (int i = 0; i < Q; i++) bl[i] |= tm[i]; } else for (int i = 0; i < Q; i++) bl[i] |= dl[i];
          }
          if ((jj & 7) == 7 || jj == s.h - 1) { full = true; for (int i = 0; i <= last >> 6 && full; i++) { u64 k = i == last >> 6 ? (last & 63) == 63 ? ~0ull : (1ull << ((last & 63) + 1)) - 1 : ~0ull; if (~bl[i] & k) full = false; } }
        }
        if (full) continue;
        for (int i = 0; i <= last >> 6; i++) { u64 k = i == last >> 6 ? (last & 63) == 63 ? ~0ull : (1ull << ((last & 63) + 1)) - 1 : ~0ull, f = ~bl[i] & k; if (f) { best[r].x = i * 64 + __builtin_ctzll(f); best[r].y = y; return; } }
      }
    };
    if (first[c + 1] - first[c] > 200 || key[c] > 30 * cell) { vector<thread> t; for (int r = 1; r < nr; r++) t.emplace_back(job, r); job(0); for (auto &x : t) x.join(); } else for (int r = 0; r < nr; r++) job(r);
    int b = -1; for (int r = 0; r < nr; r++) if (best[r].x >= 0 && (b < 0 || best[r].y + S[r].h < best[b].y + S[b].h || (best[r].y + S[r].h == best[b].y + S[b].h && best[r].x < best[b].x))) b = r;
    if (b < 0) return 1e9f; for (int r = 0; r < nr; r++) if (S[r].w < 40 && S[r].h < 40 && best[r].x >= 0) begin[{S[r].w, S[r].h}] = best[r].y;
    const Shape &s = S[b]; int x = best[b].x, y = best[b].y; out[c * 3] = x * cell - org[b][0]; out[c * 3 + 1] = y * cell - org[b][1]; out[c * 3 + 2] = float(b); used = max(used, y + s.h - 2 * gap);
    for (size_t j = 0; j < s.body.size(); j++) { u64 *o = &occ[size_t(y + gap + j) * Q]; for (auto &r : s.body[j]) for (int k = r[0]; k < r[0] + r[1]; k++) { int z = x + gap + k; o[z >> 6] |= 1ull << (z & 63); }
      int run = 0, mx = 0; for (int k = 0; k < G + 2 * gap; k++) { if (o[k >> 6] >> (k & 63) & 1) run = 0; else mx = max(mx, ++run); } room[y + gap + j] = mx; }
  }
  return used * cell;
}

// ------------------------------------------------------------------------------------------------------------------------- texels
// For every texel centre: triangle + 1 (0 = empty) and its weights of corner 1 and 2. grow: triangles are widened by that many texels (the weights then leave 0..1), texels inside a triangle always win.
extern "C" void raster(const float *uv, size_t nt, int W, int H, float widen, u32 *id, float *w) {
  vector<float> z(size_t(W) * H, 1e9f); int bands = 64; vector<vector<u32>> B(bands);
  for (size_t i = 0; i < nt; i++) { const float *t = uv + i * 6; if (!(t[0] > -1)) continue; float a = min({t[1], t[3], t[5]}) - widen - 1, b = max({t[1], t[3], t[5]}) + widen + 1; int x = max(0, int(a * bands / H)), y = min(bands - 1, int(b * bands / H)); for (int k = x; k <= y; k++) B[k].push_back(u32(i)); }
  pfor(bands, 1, [&](size_t b0, size_t b1) {
    for (size_t bd = b0; bd < b1; bd++) {
      int r0 = int(bd * H / bands), r1 = int((bd + 1) * H / bands);
      for (u32 i : B[bd]) {
        const float *t = uv + size_t(i) * 6; float x[3] = {t[0], t[2], t[4]}, y[3] = {t[1], t[3], t[5]}; float ar = (x[1] - x[0]) * (y[2] - y[0]) - (x[2] - x[0]) * (y[1] - y[0]); if (fabsf(ar) < 1e-12f) continue;
        float el[3], sg = ar > 0 ? 1 : -1; for (int e = 0; e < 3; e++) el[e] = max(1e-9f, hypotf(x[(e + 1) % 3] - x[e], y[(e + 1) % 3] - y[e]));
        int x0 = max(0, (int)floorf(min({x[0], x[1], x[2]}) - widen - .5f)), x1 = min(W - 1, (int)ceilf(max({x[0], x[1], x[2]}) + widen)), y0 = max(r0, (int)floorf(min({y[0], y[1], y[2]}) - widen - .5f)), y1 = min(r1 - 1, (int)ceilf(max({y[0], y[1], y[2]}) + widen));
        for (int j = y0; j <= y1; j++) for (int k = x0; k <= x1; k++) {
          float px = k + .5f, py = j + .5f, d = -1e9f, c[3]; for (int e = 0; e < 3; e++) { int f = (e + 1) % 3; c[e] = ((x[f] - x[e]) * (py - y[e]) - (px - x[e]) * (y[f] - y[e])) / ar; d = max(d, -c[e] * fabsf(ar) / el[e]); }          // d: distance outside in texels
          (void)sg; if (d > widen) continue; float v = max(0.f, d); size_t q = size_t(j) * W + k; if (v < z[q]) { z[q] = v; id[q] = i + 1; w[q * 2] = c[2]; w[q * 2 + 1] = c[0]; }
        }
      }
    }
  });
}
