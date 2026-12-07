"""Horde Breaker 3D — procedural model builder for Blender (5.x).

Run inside Blender:   exec(open('<repo>/assets/src/build_models.py').read()); build_all()
or headless:          blender -b -P assets/src/build_models.py -- all

Every model is authored in GAME coordinates (x right, y up, z = facing direction) through g(),
then exported as GLB into assets/models/. Each mesh object is named  p<part>m<mask>_<label>:
  part  0 torso · 1 left leg · 2 right leg · 3 left arm · 4 right arm · 5 head   (drives the vertex-shader walk cycle)
  mask  0 fixed colour · 1 tinted per instance (uniform / shirt) · 2 tinted with the weapon colour
The game merges all meshes of a file into one instanced geometry, reading the colour from each material.
"""
import bpy, bmesh, math, os, random, sys
from mathutils import Vector, Matrix, Euler

REPO = os.environ.get('HB_REPO', '/home/fares/Projects/top-lord-game')
OUT = os.path.join(REPO, 'assets', 'models')


def g(x, y, z):
    """game coords (y up, +z forward) -> blender (z up, -y forward)"""
    return Vector((x, -z, y))


# ───────────────────────── scene helpers ─────────────────────────
def collection(name):
    col = bpy.data.collections.get(name)
    if col:
        for o in list(col.objects):
            me = o.data
            bpy.data.objects.remove(o, do_unlink=True)
            if me and me.users == 0:
                bpy.data.meshes.remove(me)
    else:
        col = bpy.data.collections.new(name)
        bpy.context.scene.collection.children.link(col)
    return col


CUR = {'col': None, 'off': Vector((0, 0, 0))}
_mats = {}


def srgb2lin(c):
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def mat(hexcol, rough=0.6, metal=0.0, emit=0.0):
    key = (hexcol, round(rough, 2), round(metal, 2), round(emit, 2))
    if key in _mats and _mats[key].name in bpy.data.materials:
        return _mats[key]
    h = hexcol.lstrip('#')
    rgb = [srgb2lin(int(h[i:i + 2], 16) / 255) for i in (0, 2, 4)]
    m = bpy.data.materials.new('hb_%s_%d_%d_%d' % (h, rough * 100, metal * 100, emit * 10))
    m.use_nodes = True
    b = next(n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
    b.inputs['Base Color'].default_value = (*rgb, 1)
    b.inputs['Roughness'].default_value = rough
    b.inputs['Metallic'].default_value = metal
    if emit:
        b.inputs['Emission Color'].default_value = (*rgb, 1)
        b.inputs['Emission Strength'].default_value = emit
    m.diffuse_color = (*rgb, 1)
    _mats[key] = m
    return m


def _bake(ob):
    """apply all modifiers of ob"""
    if not ob.modifiers:
        return ob
    dg = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(ob.evaluated_get(dg))
    old = ob.data
    ob.modifiers.clear()
    ob.data = me
    if old.users == 0:
        bpy.data.meshes.remove(old)
    return ob


def _finish(ob, part, mask, col, smooth=True, sub=0, decimate=None, displace=None, bevel=0, round=0, rough=0.6, metal=0.0, emit=0.0, label='x'):
    ob.name = 'p%dm%d_%s' % (part, mask, label)
    if bevel or round:
        bv = ob.modifiers.new('bev', 'BEVEL'); bv.width = bevel or round; bv.segments = 2 if bevel else 3; bv.limit_method = 'ANGLE' if bevel else 'NONE'
        bv.harden_normals = False
    if sub:
        s = ob.modifiers.new('sub', 'SUBSURF'); s.levels = sub; s.render_levels = sub
    if displace:
        strength, size, seed = displace
        tex = bpy.data.textures.new('n%d' % seed, 'CLOUDS'); tex.noise_scale = size; tex.noise_depth = 2
        d = ob.modifiers.new('disp', 'DISPLACE'); d.texture = tex; d.strength = strength; d.mid_level = 0.5
        d.texture_coords = 'GLOBAL' if seed % 2 else 'OBJECT'
    if decimate:
        dm = ob.modifiers.new('dec', 'DECIMATE'); dm.ratio = decimate
    _bake(ob)
    ob.data.materials.clear(); ob.data.materials.append(mat(col, rough, metal, emit))
    for p in ob.data.polygons:
        p.use_smooth = smooth
    return ob


def _link(ob):
    CUR['col'].objects.link(ob)
    return ob


def skin(pts, edges, radii, part=0, mask=0, col='#ffffff', sub=1, label='skin', **kw):
    """organic tube body from a skeleton: pts in game coords, radii per point (r or (rx, rz))"""
    me = bpy.data.meshes.new(label)
    me.from_pydata([g(*p) + CUR['off'] for p in pts], edges, [])
    ob = _link(bpy.data.objects.new(label, me))
    sk = ob.modifiers.new('skin', 'SKIN'); sk.use_smooth_shade = True; sk.branch_smoothing = 0.6
    for i, r in enumerate(radii):
        if isinstance(r, (int, float)):
            r = (r, r)
        me.skin_vertices[0].data[i].radius = r
    me.skin_vertices[0].data[0].use_root = True
    return _finish(ob, part, mask, col, sub=sub, label=label, **kw)


def prim(kind, size, loc, rot=(0, 0, 0), scl=(1, 1, 1), part=0, mask=0, col='#ffffff', seg=12, label=None, **kw):
    """primitive in game coords. kind: box | sphere | cyl | cone | torus | half
       size: box (w,h,d) · sphere r · cyl (r1, r2, h) · cone (r, h) · torus (R, r)"""
    bm = bmesh.new()
    if kind == 'box':
        bmesh.ops.create_cube(bm, size=1.0)
        bmesh.ops.scale(bm, vec=Vector((size[0], size[2], size[1])), verts=bm.verts)
    elif kind in ('sphere', 'half'):
        bmesh.ops.create_uvsphere(bm, u_segments=seg, v_segments=max(6, seg * 2 // 3), radius=size)
        if kind == 'half':
            bmesh.ops.delete(bm, geom=[v for v in bm.verts if v.co.z < -1e-4], context='VERTS')
    elif kind == 'cyl':
        bmesh.ops.create_cone(bm, cap_ends=True, segments=seg, radius1=size[0], radius2=size[1], depth=size[2])
    elif kind == 'cone':
        bmesh.ops.create_cone(bm, cap_ends=True, segments=seg, radius1=size[0], radius2=0.0, depth=size[1])
    elif kind == 'torus':
        R, r = size
        verts = []
        n1, n2 = seg, max(6, seg // 2)
        for i in range(n1):
            a = i / n1 * math.tau
            ring = []
            for j in range(n2):
                b = j / n2 * math.tau
                ring.append(bm.verts.new(((R + r * math.cos(b)) * math.cos(a), (R + r * math.cos(b)) * math.sin(a), r * math.sin(b))))
            verts.append(ring)
        for i in range(n1):
            for j in range(n2):
                bm.faces.new((verts[i][j], verts[(i + 1) % n1][j], verts[(i + 1) % n1][(j + 1) % n2], verts[i][(j + 1) % n2]))
    me = bpy.data.meshes.new(kind)
    bm.to_mesh(me); bm.free()
    ob = _link(bpy.data.objects.new(kind, me))
    # game-space transform: scale (game axes) -> rotate (game euler XYZ) -> translate
    sx, sy, sz = scl
    S = Matrix.Diagonal((sx, sz, sy, 1))                       # game x,y,z scale -> blender x,z,y
    rx, ry, rz = rot
    # three.js Euler 'XYZ' (Rx·Ry·Rz) expressed in blender axes: game X = X, game Y = Z, game Z = -Y
    R = Matrix.Rotation(rx, 4, 'X') @ Matrix.Rotation(ry, 4, 'Z') @ Matrix.Rotation(-rz, 4, 'Y')
    T = Matrix.Translation(g(*loc) + CUR['off'])
    me.transform(T @ R @ S)
    return _finish(ob, part, mask, col, label=label or kind, **kw)


def limb(r0, a, b, r1=None, part=0, mask=0, col='#ffffff', label='limb', mid=None, **kw):
    """tapered limb from a to b (game coords) using a 2-3 node skin"""
    pts = [a] + ([mid] if mid else []) + [b]
    rs = [r0] + ([(r0 + (r1 or r0)) / 2] if mid else []) + [r1 or r0]
    return skin(pts, [(i, i + 1) for i in range(len(pts) - 1)], rs, part, mask, col, label=label, **kw)


def _tris(o):
    return sum(len(p.vertices) - 2 for p in o.data.polygons)


def beam(w, h, a, b, part=0, mask=0, col='#ffffff', label='beam', offset=(0, 0), **kw):
    """box of section w x h from a to b (game coords); offset shifts it along its own width/height axes"""
    A, B = g(*a), g(*b)
    d = B - A
    bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=Vector((w, d.length, h)), verts=bm.verts)
    bmesh.ops.translate(bm, vec=Vector((offset[0], 0, offset[1])), verts=bm.verts)
    me = bpy.data.meshes.new(label); bm.to_mesh(me); bm.free()
    q = d.normalized().to_track_quat('Y', 'Z')
    me.transform(Matrix.Translation((A + B) / 2 + CUR['off']) @ q.to_matrix().to_4x4())
    ob = _link(bpy.data.objects.new(label, me))
    return _finish(ob, part, mask, col, label=label, **kw)


def export(name, objs=None, budget=None):
    os.makedirs(OUT, exist_ok=True)
    objs = objs or list(CUR['col'].objects)
    if budget:
        # decimate the heaviest meshes until the whole model fits the triangle budget (instanced hundreds of times)
        for _ in range(4):
            tot = sum(_tris(o) for o in objs)
            if tot <= budget * 1.03:
                break
            big = [o for o in objs if _tris(o) > 90]
            heavy = sum(_tris(o) for o in big)
            ratio = max(0.15, 1 - (tot - budget) / max(1, heavy))
            for o in big:
                d = o.modifiers.new('dec', 'DECIMATE'); d.ratio = ratio; d.use_collapse_triangulate = True
                _bake(o)
    for o in bpy.context.view_layer.objects:
        o.select_set(False)
    for o in objs:
        o.select_set(True)
    path = os.path.join(OUT, name + '.glb')
    # export in game space: undo the preview offset
    off = CUR['off'].copy()
    for o in objs:
        o.location -= off
    import logging, io, contextlib
    logging.disable(logging.CRITICAL)
    with contextlib.redirect_stdout(io.StringIO()):
      bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', use_selection=True, export_apply=True, export_yup=True,
                              export_normals=True, export_texcoords=False, export_materials='EXPORT', export_extras=False,
                              export_animations=False, export_cameras=False, export_lights=False)
    logging.disable(logging.NOTSET)
    for o in objs:
        o.location += off
        o.select_set(False)
    tris = sum(sum(len(p.vertices) - 2 for p in o.data.polygons) for o in objs)
    print('exported %s  objects=%d  tris=%d  %.1f KB' % (name, len(objs), tris, os.path.getsize(path) / 1024))
    return tris


def begin(name, off=(0, 0, 0)):
    CUR['col'] = collection(name)
    CUR['off'] = Vector(off)
    random.seed(hash(name) & 0xffff)


# ───────────────────────── soldier ─────────────────────────
def build_soldier(off=(0, 0, 0)):
    begin('soldier', off)
    UNI, VEST, STRAP, BOOT, SKIN, METAL, GLOVE = '#e8e8e8', '#4b4632', '#2e2b22', '#1e1f24', '#d9a888', '#1f2228', '#24221f'
    for sx, part in ((-1, 1), (1, 2)):
        limb(0.1, (sx * 0.105, 0.94, 0), (sx * 0.115, 0.13, -0.012), 0.058, part, 1, UNI, mid=(sx * 0.114, 0.52, 0.03), label='leg')
        prim('sphere', 0.068, (sx * 0.115, 0.52, 0.07), scl=(1.05, 1.1, 0.55), part=part, col='#2c3038', seg=10, label='kneepad')
        prim('box', (0.07, 0.15, 0.12), (sx * 0.205, 0.72, 0.0), part=part, col='#3c3a2c', round=0.025, label='thighpocket')
        prim('box', (0.13, 0.14, 0.28), (sx * 0.115, 0.075, 0.045), part=part, col=BOOT, round=0.045, rough=0.5, label='boot')
        prim('box', (0.14, 0.03, 0.3), (sx * 0.115, 0.015, 0.045), part=part, col='#0e0f12', round=0.01, label='sole')
    # torso
    skin([(0, 0.92, 0), (0, 1.08, 0), (0, 1.3, 0.01), (0, 1.43, 0)], [(0, 1), (1, 2), (2, 3)],
         [(0.16, 0.13), (0.145, 0.12), (0.19, 0.14), (0.16, 0.12)], 0, 1, UNI, label='torso')
    prim('box', (0.42, 0.38, 0.33), (0, 1.25, 0.005), col=VEST, round=0.07, label='vest')
    for px in (-0.12, 0, 0.12):
        prim('box', (0.1, 0.12, 0.07), (px, 1.15, 0.175), col='#3e3a29', round=0.02, label='pouch')
    prim('box', (0.09, 0.07, 0.06), (-0.12, 1.34, 0.175), col='#2a2820', round=0.015, label='radio')
    prim('cyl', (0.175, 0.175, 0.07), (0, 1.0, 0), scl=(1.05, 1, 0.8), col='#2a2620', seg=16, label='belt')
    prim('box', (0.06, 0.06, 0.02), (0, 1.0, 0.14), col='#9a8a60', metal=0.6, rough=0.3, label='buckle')
    # backpack
    prim('box', (0.34, 0.4, 0.2), (0, 1.25, -0.24), col='#5c5236', round=0.06, label='pack')
    prim('box', (0.24, 0.14, 0.09), (0, 1.11, -0.35), col='#4c4430', round=0.03, label='packpocket')
    prim('cyl', (0.06, 0.06, 0.36), (0, 1.48, -0.22), rot=(0, 0, math.pi / 2), col='#3c4630', seg=10, label='bedroll')
    prim('cyl', (0.006, 0.006, 0.42), (0.11, 1.62, -0.27), col='#111111', seg=5, label='antenna')
    for sx in (-1, 1):
        prim('box', (0.055, 0.025, 0.36), (sx * 0.11, 1.43, -0.06), rot=(0.25, 0, 0), col=STRAP, label='strap')
        prim('sphere', 0.095, (sx * 0.23, 1.41, 0), scl=(1, 0.9, 1), part=0, mask=1, col=UNI, seg=10, label='shoulder')
        prim('box', (0.12, 0.07, 0.15), (sx * 0.24, 1.46, 0), col=VEST, round=0.025, label='shoulderpad')
    # head
    prim('cyl', (0.055, 0.06, 0.1), (0, 1.5, 0), part=5, col=SKIN, seg=10, label='neck')
    prim('sphere', 0.1, (0, 1.615, 0.01), scl=(0.95, 1.14, 1.05), part=5, col=SKIN, seg=14, rough=0.55, label='head')
    prim('sphere', 0.022, (0, 1.6, 0.113), scl=(0.8, 1.2, 1), part=5, col='#c99476', seg=8, label='nose')
    for sx in (-1, 1):
        prim('sphere', 0.026, (sx * 0.096, 1.61, 0.0), scl=(0.5, 1.1, 0.8), part=5, col='#c99476', seg=8, label='ear')
    prim('box', (0.15, 0.06, 0.07), (0, 1.535, 0.07), part=5, col='#3a3a36', round=0.02, label='balaclava')
    prim('half', 0.135, (0, 1.64, -0.005), scl=(1, 1.0, 1.1), part=5, mask=1, col='#c4cad2', seg=18, rough=0.45, label='helmet')
    prim('torus', (0.134, 0.014), (0, 1.645, -0.005), scl=(1, 1, 1.1), part=5, mask=1, col='#a9b0ba', seg=20, label='rim')
    prim('box', (0.18, 0.055, 0.04), (0, 1.675, 0.125), part=5, col='#121418', round=0.015, label='goggles')
    prim('box', (0.15, 0.035, 0.02), (0, 1.675, 0.145), part=5, col='#ff9a2e', emit=2.0, rough=0.1, label='lens')
    prim('box', (0.045, 0.05, 0.045), (0, 1.75, 0.115), part=5, col='#1b1d22', label='nvgmount')
    for sx in (-1, 1):
        prim('box', (0.03, 0.045, 0.09), (sx * 0.13, 1.66, -0.02), part=5, col='#2b2e33', label='rail')
    # arms: left (support, part 3) reaches the handguard, right (trigger, part 4) on the grip
    limb(0.062, (-0.23, 1.4, 0), (-0.06, 1.21, 0.44), 0.048, 3, 1, UNI, mid=(-0.24, 1.16, 0.13), label='larm')
    prim('sphere', 0.05, (-0.055, 1.21, 0.46), scl=(1, 0.85, 1.2), part=3, col=GLOVE, seg=8, label='lglove')
    limb(0.062, (0.23, 1.4, 0), (0.075, 1.18, 0.23), 0.048, 4, 1, UNI, mid=(0.23, 1.15, 0.08), label='rarm')
    prim('sphere', 0.05, (0.07, 1.18, 0.25), scl=(1, 0.85, 1.2), part=4, col=GLOVE, seg=8, label='rglove')
    # rifle (moves with the support arm)
    gx, gy = 0.05, 1.245
    prim('box', (0.06, 0.095, 0.38), (gx, gy, 0.3), part=3, mask=2, col='#ffffff', bevel=0.01, rough=0.35, metal=0.3, label='receiver')
    prim('box', (0.055, 0.085, 0.22), (gx + 0.01, gy - 0.02, 0.04), part=3, mask=2, col='#ffffff', round=0.015, rough=0.4, label='stock')
    prim('box', (0.068, 0.075, 0.24), (gx, gy - 0.005, 0.56), part=3, col=METAL, bevel=0.01, rough=0.35, metal=0.5, label='handguard')
    prim('box', (0.028, 0.014, 0.52), (gx, gy + 0.055, 0.4), part=3, col=METAL, metal=0.6, rough=0.3, label='toprail')
    prim('cyl', (0.018, 0.018, 0.3), (gx, gy + 0.005, 0.8), rot=(math.pi / 2, 0, 0), part=3, col=METAL, seg=8, metal=0.7, rough=0.3, label='barrel')
    prim('cyl', (0.028, 0.028, 0.08), (gx, gy + 0.005, 0.96), rot=(math.pi / 2, 0, 0), part=3, col='#14161a', seg=8, metal=0.7, rough=0.3, label='muzzle')
    prim('box', (0.045, 0.16, 0.07), (gx, gy - 0.11, 0.33), rot=(0.3, 0, 0), part=3, col=METAL, bevel=0.008, label='mag')
    prim('box', (0.038, 0.09, 0.045), (gx, gy - 0.08, 0.16), rot=(-0.3, 0, 0), part=3, col=METAL, label='grip')
    prim('cyl', (0.028, 0.028, 0.17), (gx, gy + 0.1, 0.3), rot=(math.pi / 2, 0, 0), part=3, col='#16181c', seg=10, metal=0.6, rough=0.25, label='scope')
    prim('cyl', (0.024, 0.024, 0.006), (gx, gy + 0.1, 0.386), rot=(math.pi / 2, 0, 0), part=3, col='#66d0ff', seg=10, emit=1.5, rough=0.05, label='scopelens')
    return export('soldier', budget=3600)


# ───────────────────────── zombies ─────────────────────────
def build_zombie(name, skin_c='#a9ae8f', pants='#2c3140', fat=False, extra=None, budget=2400, lod=False, off=(0, 0, 0)):
    begin(name, off)
    SK, DARK, BLOOD, BONE = skin_c, '#2a1414', '#5a0c0c', '#d9cfb4'
    f = 1.5 if fat else 1.0
    q = dict(displace=(0.012, 0.06, 3)) if not lod else {}
    # legs: pants (fixed), torn at one knee, one shoe missing
    for sx, part in ((-1, 1), (1, 2)):
        limb(0.09 * (1.25 if fat else 1), (sx * 0.1 * min(f, 1.3), 0.93, 0), (sx * 0.115, 0.12, -0.02), 0.055, part, 0, pants,
             mid=(sx * 0.12, 0.5, 0.05), label='leg')
        if sx < 0:
            prim('box', (0.12, 0.12, 0.27), (sx * 0.115, 0.07, 0.04), part=part, col='#2a2420', round=0.04, label='shoe')
        else:
            limb(0.045, (sx * 0.115, 0.1, -0.02), (sx * 0.115, 0.04, 0.12), 0.04, part, 0, SK, label='barefoot', sub=1)
            if not lod:
                prim('sphere', 0.06, (sx * 0.12, 0.5, 0.1), scl=(1, 1, 0.5), part=part, col=SK, seg=8, label='kneeskin')
        if not lod:
            for k in range(3):
                prim('cone', (0.035, 0.12), (sx * (0.1 + 0.03 * k), 0.17, 0.05 + 0.02 * k), rot=(math.pi, 0, 0.2 * sx), part=part, col=pants, seg=5, label='rag')
    # hunched torso (shirt is tinted per zombie)
    tw = 1.0 if not fat else 1.55
    skin([(0, 0.92, 0), (0, 1.08, 0.04), (0, 1.27, 0.1), (0, 1.38, 0.13)], [(0, 1), (1, 2), (2, 3)],
         [(0.15 * tw, 0.12 * tw), (0.14 * tw, 0.13 * tw * (1.3 if fat else 1)), (0.17 * min(tw, 1.3), 0.12 * min(tw, 1.3)), (0.14, 0.1)], 0, 1, '#ffffff', label='torso', **q)
    prim('cyl', (0.155 * tw, 0.155 * tw, 0.06), (0, 0.95, 0.0), scl=(1.05, 1, 0.8), col='#231c17', seg=14, label='belt')
    # exposed belly / ribs through the torn shirt
    prim('sphere', 0.1 * tw, (0.05, 1.09, 0.1 + 0.05 * tw), scl=(1.15, 0.85, 0.55), col=SK, seg=10, label='belly')
    if not lod:
        for k in range(3):
            prim('box', (0.09, 0.016, 0.03), (-0.07, 1.2 + k * 0.04, 0.2 + 0.02 * (tw - 1)), rot=(0, 0, -0.15), col=BONE, round=0.006, label='rib')
        prim('sphere', 0.05, (-0.07, 1.24, 0.19), scl=(1.1, 1.3, 0.4), col=BLOOD, seg=8, rough=0.3, label='wound')
        for k in range(4):
            prim('cone', (0.04, 0.12), (-0.12 + k * 0.08, 0.86, 0.1 * tw - 0.02), rot=(math.pi + 0.2, 0, 0), col='#ffffff', mask=1, seg=5, label='hem')
    for sx in (-1, 1):
        prim('sphere', 0.085, (sx * 0.2 * min(f, 1.3), 1.36, 0.1), part=0, mask=1, col='#ffffff', seg=10, label='shoulder')
    # neck + head pushed forward
    limb(0.055, (0, 1.4, 0.13), (0, 1.5, 0.19), 0.05, 5, 0, SK, label='neck')
    prim('sphere', 0.1, (0, 1.58, 0.22), scl=(0.95, 1.12, 1.08), part=5, col=SK, seg=14, label='skull', **q)
    prim('box', (0.13, 0.03, 0.035), (0, 1.645, 0.31), part=5, col=SK, round=0.012, label='brow')
    for sx in (-1, 1):
        prim('sphere', 0.03, (sx * 0.04, 1.6, 0.3), part=5, col='#120606', seg=8, label='socket')
        prim('sphere', 0.017, (sx * 0.04, 1.6, 0.315), part=5, col='#ff2a1e', emit=6.0, seg=8, label='eye')
        prim('sphere', 0.024, (sx * 0.1, 1.59, 0.2), scl=(0.5, 1.1, 0.8), part=5, col=SK, seg=8, label='ear')
    prim('box', (0.11, 0.07, 0.1), (0, 1.47, 0.27), rot=(0.35, 0, 0), part=5, col=SK, round=0.025, label='jaw')
    prim('box', (0.08, 0.05, 0.03), (0, 1.505, 0.315), rot=(0.2, 0, 0), part=5, col='#250505', label='mouth')
    if not lod:
        for k in range(-2, 3):
            prim('cone', (0.008, 0.025), (k * 0.016, 1.53, 0.33), rot=(math.pi, 0, 0), part=5, col=BONE, seg=4, label='tooth')
        for k in range(5):
            a = random.uniform(-1, 1)
            prim('cone', (0.02, 0.07), (a * 0.06, 1.69, 0.2 + random.uniform(-0.06, 0.04)), rot=(random.uniform(-0.6, 0.2), 0, a * 0.6), part=5, col='#2b2620', seg=4, label='hair')
    # arms reaching forward, torn sleeves (tinted) over bare skin, clawed hands
    for sx, part in ((-1, 3), (1, 4)):
        ax = sx * 0.2 * min(f, 1.3)
        hi = 0.05 if sx < 0 else -0.02
        sh, el, wr = (ax, 1.37, 0.1), (ax + sx * 0.02, 1.3 + hi, 0.37), (ax - sx * 0.03, 1.3 + hi * 1.5, 0.62)
        limb(0.06 * (1.3 if fat else 1), sh, el, 0.048 * (1.3 if fat else 1), part, 0, SK, label='upperarm', **q)
        limb(0.046 * (1.3 if fat else 1), el, wr, 0.036, part, 0, SK, label='forearm', **q)
        prim('cyl', (0.072 * (1.3 if fat else 1), 0.064 * (1.3 if fat else 1), 0.14), ((sh[0] + el[0]) / 2, (sh[1] + el[1]) / 2 + 0.01, 0.17), rot=(1.45, 0, 0), part=part, mask=1, col='#ffffff', seg=10, label='sleeve')
        prim('sphere', 0.045, (wr[0], wr[1], wr[2] + 0.04), scl=(1, 0.6, 1.2), part=part, col=SK, seg=8, label='hand')
        if not lod:
            for k in range(-1, 2):
                limb(0.011, (wr[0] + k * 0.025, wr[1], wr[2] + 0.07), (wr[0] + k * 0.03, wr[1] - 0.05, wr[2] + 0.14), 0.006, part, 0, '#7a7a60', sub=1, label='claw')
    if extra:
        extra()
    return export(name, budget=budget)


def zombie_variants():
    tris = {}
    tris['zombie'] = build_zombie('zombie')
    tris['zombie_lod'] = build_zombie('zombie_lod', budget=650, lod=True)

    def shield():
        prim('box', (0.56, 0.86, 0.05), (-0.1, 1.06, 0.72), rot=(-0.08, 0, 0), part=3, col='#8b95a3', bevel=0.012, metal=0.6, rough=0.35, label='shield')
        prim('box', (0.4, 0.13, 0.02), (-0.1, 1.27, 0.76), rot=(-0.08, 0, 0), part=3, col='#9fd6ff', rough=0.05, metal=0.2, label='visor')
        for y in (0.7, 1.42):
            prim('box', (0.58, 0.06, 0.06), (-0.1, y, 0.74), rot=(-0.08, 0, 0), part=3, col='#ffcc1a', label='stripe')
        prim('half', 0.12, (0, 1.63, 0.21), scl=(1, 1, 1.1), part=5, col='#1c2a40', seg=14, rough=0.35, label='riothelmet')
    tris['zombie_shield'] = build_zombie('zombie_shield', extra=shield)

    def armor():
        prim('half', 0.125, (0, 1.63, 0.2), scl=(1, 1.05, 1.12), part=5, col='#4b5260', seg=14, metal=0.6, rough=0.4, label='helm')
        prim('box', (0.2, 0.04, 0.04), (0, 1.6, 0.33), part=5, col='#111318', label='slit')
        prim('box', (0.4, 0.36, 0.32), (0, 1.2, 0.07), rot=(0.22, 0, 0), col='#7d8796', round=0.06, metal=0.6, rough=0.35, label='plate')
        for sx in (-1, 1):
            prim('half', 0.12, (sx * 0.22, 1.38, 0.1), rot=(0, 0, -sx * 0.5), scl=(1.2, 0.8, 1.1), col='#5b6372', seg=12, metal=0.6, rough=0.4, label='pauldron')
            prim('cyl', (0.06, 0.055, 0.16), (sx * 0.2, 1.31, 0.5), rot=(1.5, 0, 0), part=3 if sx < 0 else 4, col='#5b6372', metal=0.6, rough=0.4, seg=10, label='bracer')
            prim('cyl', (0.08, 0.07, 0.2), (sx * 0.115, 0.4, 0.06), part=1 if sx < 0 else 2, col='#5b6372', metal=0.6, rough=0.4, seg=10, label='greave')
    tris['zombie_armor'] = build_zombie('zombie_armor', skin_c='#9a8f86', pants='#252a35', extra=armor)

    def pustules():
        for (x, y, z, r) in ((0.18, 1.2, 0.32, 0.07), (-0.16, 1.05, 0.33, 0.06), (0.05, 0.98, 0.36, 0.08), (-0.22, 1.28, 0.26, 0.05), (0.25, 1.0, 0.27, 0.055), (0.0, 1.32, -0.2, 0.09), (-0.2, 1.1, -0.18, 0.07)):
            prim('sphere', r, (x, y, z), part=0, col='#d9ff5a', emit=2.5, seg=10, rough=0.2, label='pustule')
        for k in range(4):
            prim('box', (0.12, 0.012, 0.012), (-0.02, 1.0 + k * 0.06, 0.36), rot=(0, 0, 0.4), col='#20140e', label='stitch')
    tris['zombie_bloat'] = build_zombie('zombie_bloat', skin_c='#9fb86a', pants='#3f4a2a', fat=True, extra=pustules)

    def sacs():
        prim('sphere', 0.17, (0, 1.3, -0.17), scl=(1.2, 1, 0.8), col='#a6e83a', emit=1.2, seg=12, rough=0.15, label='acidsac')
        prim('sphere', 0.1, (0.13, 1.48, -0.1), col='#a6e83a', emit=1.2, seg=10, rough=0.15, label='acidsac2')
        prim('sphere', 0.08, (-0.14, 1.15, -0.15), col='#a6e83a', emit=1.2, seg=10, rough=0.15, label='acidsac3')
        prim('sphere', 0.035, (0, 1.5, 0.32), part=5, col='#d6ff3a', emit=5.0, seg=8, label='acidmouth')
        prim('cone', (0.03, 0.12), (0, 1.44, 0.34), rot=(math.pi, 0, 0), part=5, col='#c8ff3a', emit=3.0, seg=6, label='drool')
    tris['zombie_spit'] = build_zombie('zombie_spit', skin_c='#7fa85a', pants='#2f3a2a', extra=sacs)
    return tris


# ───────────────────────── hulking villains ─────────────────────────
# shared skeleton (pivots used by the game's walk shader): hip 0.9, shoulder 1.55
def hulk_body(SK, mask=0, pants='#3a2520', lump=0.05, fat=1.0, head=True, q=2):
    D = dict(displace=(lump, 0.18, 5), sub=q)
    for sx, part in ((-1, 1), (1, 2)):
        limb(0.19, (sx * 0.24, 0.92, 0), (sx * 0.27, 0.14, -0.02), 0.13, part, mask, SK, mid=(sx * 0.29, 0.5, 0.08), label='leg', **D)
        prim('sphere', 0.16, (sx * 0.27, 0.08, 0.08), scl=(1.1, 0.55, 1.5), part=part, mask=mask, col=SK, seg=14, label='foot', **D)
        for k in (-1, 0, 1):
            prim('cone', (0.035, 0.09), (sx * 0.27 + k * 0.07, 0.05, 0.3), rot=(math.pi / 2, 0, 0), part=part, col='#2a2420', seg=6, label='toenail')
    prim('sphere', 0.34 * fat, (0, 0.92, 0), scl=(1.1, 0.62, 0.9), col=pants, seg=16, label='trousers', displace=(0.02, 0.1, 6))
    skin([(0, 0.95, 0), (0, 1.2, 0.08 * fat), (0, 1.48, 0.05), (0, 1.72, -0.06)], [(0, 1), (1, 2), (2, 3)],
         [(0.34 * fat, 0.3 * fat), (0.44 * fat, 0.42 * fat), (0.5, 0.38), (0.34, 0.28)], 0, mask, SK, label='torso', **D)
    # pecs + abs definition
    for sx in (-1, 1):
        prim('sphere', 0.2, (sx * 0.17, 1.46, 0.3), scl=(1.15, 0.75, 0.55), mask=mask, col=SK, seg=14, label='pec', **D)
    if fat < 1.2:
        for r in range(3):
            for sx in (-1, 1):
                prim('sphere', 0.075, (sx * 0.08, 1.25 - r * 0.11, 0.4 + 0.02 * (2 - r) - 0.02), scl=(1, 0.8, 0.5), mask=mask, col=SK, seg=8, label='abs')
    # trapezius hump + neck
    prim('sphere', 0.33, (0, 1.72, -0.04), scl=(1.6, 0.7, 1.0), mask=mask, col=SK, seg=16, label='traps', **D)
    if head:
        prim('sphere', 0.15, (0, 1.72, 0.36), scl=(1.0, 1.05, 1.05), part=5, mask=mask, col=SK, seg=16, label='head', displace=(0.015, 0.06, 7), sub=1)
        prim('box', (0.24, 0.1, 0.16), (0, 1.6, 0.42), part=5, mask=mask, col=SK, round=0.04, label='jaw')
        prim('box', (0.2, 0.05, 0.05), (0, 1.79, 0.48), part=5, mask=mask, col=SK, round=0.02, label='brow')
        for k in range(-2, 3):
            prim('cone', (0.018, 0.07), (k * 0.045, 1.66, 0.5), rot=(0, 0, 0) if abs(k) == 2 else (math.pi, 0, 0), part=5, col='#e9dfcc', seg=5, label='tusk')
        for sx in (-1, 1):
            prim('sphere', 0.028, (sx * 0.055, 1.75, 0.49), part=5, col='#ffd21a', emit=8.0, seg=8, label='eye')
    # gorilla arms
    for sx, part in ((-1, 3), (1, 4)):
        prim('sphere', 0.26, (sx * 0.56, 1.58, 0.02), scl=(1, 0.95, 1), part=part, mask=mask, col=SK, seg=16, label='delt', **D)
        limb(0.21, (sx * 0.6, 1.52, 0.02), (sx * 0.7, 1.08, 0.12), 0.18, part, mask, SK, label='upperarm', **D)
        limb(0.2, (sx * 0.7, 1.08, 0.12), (sx * 0.64, 0.66, 0.28), 0.17, part, mask, SK, mid=(sx * 0.72, 0.88, 0.2), label='forearm', **D)
        prim('sphere', 0.21, (sx * 0.63, 0.53, 0.32), scl=(1, 0.9, 1.15), part=part, mask=mask, col=SK, seg=16, label='fist', **D)
        for k in range(4):
            prim('sphere', 0.06, (sx * 0.63 + (k - 1.5) * 0.085, 0.5, 0.5), part=part, mask=mask, col=SK, seg=8, label='knuckle')


def build_brute():
    begin('brute')
    hulk_body('#ffffff', mask=1, lump=0.045, q=1)
    for k in range(5):
        prim('cone', (0.06, 0.26), ((k - 2) * 0.16, 1.62 - abs(k - 2) * 0.08, -0.32), rot=(-0.9, 0, 0), col='#e9dfcc', seg=6, label='spike')
    prim('torus', (0.36, 0.035), (0, 0.98, 0), scl=(1.1, 1, 0.92), col='#4a4a50', seg=24, metal=0.7, rough=0.4, label='chainbelt')
    for sx in (-1, 1):
        prim('torus', (0.2, 0.03), (sx * 0.68, 0.78, 0.22), rot=(math.pi / 2 - 0.3, 0, 0), col='#55555c', seg=16, metal=0.7, rough=0.4, part=3 if sx < 0 else 4, label='shackle')
    return export('brute', budget=9000)


def build_warlord():
    begin('boss_warlord')
    SK, IRON, GOLD, CLOTH = '#8a4a3c', '#33363d', '#c08a2a', '#5a0f12'
    hulk_body(SK, pants='#24181a', lump=0.06, head=False)
    # horned skull helm
    prim('sphere', 0.17, (0, 1.74, 0.36), scl=(1.05, 1.0, 1.1), part=5, col='#e6dcc4', seg=16, rough=0.5, label='skullhelm')
    prim('box', (0.26, 0.11, 0.18), (0, 1.6, 0.44), part=5, col='#d6caae', round=0.04, label='skulljaw')
    for sx in (-1, 1):
        prim('sphere', 0.045, (sx * 0.065, 1.75, 0.5), part=5, col='#1a0505', seg=8, label='socket')
        prim('sphere', 0.03, (sx * 0.065, 1.75, 0.52), part=5, col='#ff3a1a', emit=10.0, seg=8, label='eye')
        skin([(sx * 0.14, 1.82, 0.36), (sx * 0.34, 1.92, 0.3), (sx * 0.45, 2.15, 0.22), (sx * 0.42, 2.38, 0.3)], [(0, 1), (1, 2), (2, 3)],
             [0.07, 0.06, 0.04, 0.008], 5, 0, '#2a2420', label='horn', sub=2)
    for k in range(-2, 3):
        prim('cone', (0.02, 0.08), (k * 0.05, 1.56, 0.53), part=5, col='#f0e6cc', seg=5, label='fang')
    # spiked pauldrons
    for sx, part in ((-1, 3), (1, 4)):
        prim('half', 0.33, (sx * 0.58, 1.66, 0.02), rot=(0, 0, -sx * 0.35), scl=(1.1, 0.8, 1.1), part=part, col=IRON, seg=18, metal=0.75, rough=0.35, label='pauldron')
        prim('torus', (0.33, 0.025), (sx * 0.58, 1.66, 0.02), rot=(0, 0, -sx * 0.35), scl=(1.1, 1, 1.1), part=part, col=GOLD, seg=24, metal=0.9, rough=0.25, label='trim')
        for k in range(3):
            prim('cone', (0.06, 0.32), (sx * (0.52 + k * 0.11), 1.92 - k * 0.06, 0.02 + (k - 1) * 0.12), rot=(0, 0, -sx * (0.25 + k * 0.3)), part=part, col='#d8d2c4', seg=8, metal=0.4, rough=0.3, label='spike')
        prim('cyl', (0.22, 0.2, 0.3), (sx * 0.66, 0.78, 0.22), rot=(0.35, 0, 0), part=part, col=IRON, seg=14, metal=0.75, rough=0.35, label='gauntlet')
    # chest harness, skull trophies, war skirt
    prim('box', (1.0, 0.12, 0.06), (0, 1.38, 0.45), rot=(0, 0, 0.6), col='#3a2618', round=0.02, label='harness')
    prim('box', (1.0, 0.12, 0.06), (0, 1.38, 0.45), rot=(0, 0, -0.6), col='#3a2618', round=0.02, label='harness2')
    prim('cyl', (0.12, 0.12, 0.05), (0, 1.38, 0.5), rot=(math.pi / 2, 0, 0), col=GOLD, seg=16, metal=0.9, rough=0.25, label='medallion')
    prim('cyl', (0.4, 0.4, 0.12), (0, 0.98, 0), scl=(1.15, 1, 0.95), col='#2a1c14', seg=24, label='belt')
    for k in range(3):
        prim('sphere', 0.07, ((k - 1) * 0.2, 0.92, 0.42), scl=(0.9, 1.0, 0.9), col='#e6dcc4', seg=10, label='trophy')
    for k in range(10):
        a = (k / 10) * math.tau
        prim('box', (0.2, 0.42, 0.04), (math.sin(a) * 0.42, 0.7, math.cos(a) * 0.36), rot=(0.15 * math.cos(a), a, 0), col=CLOTH if k % 2 else IRON, metal=0 if k % 2 else 0.7, rough=0.8 if k % 2 else 0.4, round=0.012, label='skirt')
    # tattered cape
    skin([(0, 1.75, -0.3), (0, 1.2, -0.48), (0, 0.55, -0.55)], [(0, 1), (1, 2)], [(0.55, 0.05), (0.62, 0.05), (0.66, 0.04)], 0, 0, CLOTH, label='cape', sub=1, displace=(0.06, 0.25, 9))
    # giant cleaver in the right fist
    F = Vector((0.63, 0.53, 0.36)); D = Vector((0.34, 0.88, 0.28)).normalized()
    P = lambda t: tuple(F + D * t)
    beam(0.07, 0.07, P(-0.25), P(0.42), part=4, col='#2a1c14', label='hilt')
    beam(0.1, 0.5, P(0.38), P(0.48), part=4, col=GOLD, metal=0.9, rough=0.3, bevel=0.015, label='guard')
    beam(0.05, 0.6, P(0.46), P(1.85), part=4, col='#8c9096', metal=0.85, rough=0.25, bevel=0.02, label='blade', offset=(0, 0.08))
    beam(0.056, 0.1, P(0.46), P(1.87), part=4, col='#d0d6de', metal=0.9, rough=0.15, label='edge', offset=(0, 0.4))
    beam(0.054, 0.28, P(1.2), P(1.6), part=4, col='#5a1212', rough=0.3, label='bloodstain', offset=(0, 0.2))
    return export('boss_warlord', budget=26000)


def build_abomination():
    begin('boss_abom')
    SK, FLESH, TUM = '#7f8f5c', '#a84a52', '#c8ff4a'
    hulk_body(SK, pants='#2c2a1e', lump=0.08, fat=1.45, head=False)
    # small sunken head with many eyes
    prim('sphere', 0.15, (0, 1.68, 0.42), scl=(1.1, 0.9, 1.0), part=5, col=SK, seg=14, label='head', displace=(0.02, 0.05, 11), sub=1)
    for (x, y) in ((-0.06, 1.72), (0.06, 1.72), (0.0, 1.78), (-0.1, 1.66), (0.1, 1.66)):
        prim('sphere', 0.022, (x, y, 0.55), part=5, col='#ff4a1a', emit=10.0, seg=8, label='eye')
    # belly maw with teeth
    prim('sphere', 0.3, (0, 1.12, 0.52), scl=(1.1, 0.75, 0.35), col='#3a0808', seg=18, label='maw')
    prim('torus', (0.3, 0.05), (0, 1.12, 0.6), rot=(math.pi / 2, 0, 0), scl=(1.1, 0.75, 1), col=FLESH, seg=24, label='lips')
    for k in range(14):
        a = k / 14 * math.tau
        prim('cone', (0.035, 0.13), (math.cos(a) * 0.3, 1.12 + math.sin(a) * 0.22, 0.62), rot=(0, 0, a + math.pi / 2), col='#efe6c8', seg=5, label='tooth')
    prim('sphere', 0.1, (0, 1.0, 0.6), scl=(1.3, 0.6, 1.2), col='#d65a7a', seg=10, rough=0.2, label='tongue')
    # glowing tumours
    random.seed(42)
    for k in range(18):
        a = random.uniform(0, math.tau); y = random.uniform(1.0, 1.75)
        r = 0.5 if y < 1.5 else 0.4
        prim('sphere', random.uniform(0.07, 0.15), (math.cos(a) * r * 0.95, y, math.sin(a) * r * 0.9 - 0.05), part=0, col=TUM, emit=3.0, seg=10, rough=0.2, label='tumor')
    # stitched seams + hooks
    for k in range(7):
        prim('box', (0.16, 0.015, 0.015), (-0.32 + k * 0.03, 1.5 - k * 0.09, 0.46), rot=(0, 0, 0.9), col='#1a100c', label='stitch')
    # extra spindly arms sprouting from the chest
    for sx in (-1, 1):
        limb(0.05, (sx * 0.32, 1.42, 0.35), (sx * 0.55, 1.35, 0.75), 0.035, 0, 0, FLESH, mid=(sx * 0.48, 1.5, 0.55), label='extraarm', sub=1)
        for k in range(3):
            limb(0.015, (sx * 0.55, 1.35, 0.75), (sx * (0.55 + (k - 1) * 0.05), 1.3, 0.88), 0.005, 0, 0, '#5a4a3a', label='talon', sub=1)
    # chains and meat hooks hanging from the fists
    for sx, part in ((-1, 3), (1, 4)):
        for k in range(4):
            prim('torus', (0.06, 0.016), (sx * 0.63, 0.4 - k * 0.08, 0.36), rot=(0, (k % 2) * math.pi / 2, 0), part=part, col='#55555c', seg=10, metal=0.8, rough=0.35, label='chain')
        prim('torus', (0.1, 0.022), (sx * 0.63, 0.04, 0.38), rot=(0, math.pi / 2, 0), part=part, col='#8a8a90', seg=14, metal=0.85, rough=0.3, label='hook')
    return export('boss_abom', budget=26000)


def build_titan():
    begin('boss_titan')
    ROCK, LAVA, DARK = '#8a8178', '#ff6a1a', '#5b544e'
    hulk_body(ROCK, pants=DARK, lump=0.09, head=False, q=1)
    # rock crown head + molten eyes
    prim('sphere', 0.17, (0, 1.72, 0.36), scl=(1.1, 1.0, 1.0), part=5, col=ROCK, seg=12, label='head', displace=(0.04, 0.08, 13), sub=1)
    prim('box', (0.3, 0.05, 0.03), (0, 1.74, 0.52), part=5, col=LAVA, emit=12.0, label='visor')
    prim('box', (0.18, 0.04, 0.03), (0, 1.62, 0.52), part=5, col=LAVA, emit=8.0, label='mouthglow')
    for k in range(6):
        a = (k - 2.5) * 0.35
        prim('cone', (0.06, 0.26), (math.sin(a) * 0.16, 1.9, 0.36 + math.cos(a) * 0.05 - 0.05), rot=(0, 0, -a * 0.6), part=5, col=DARK, seg=5, label='crown', displace=(0.02, 0.05, 14))
    # boulder armour plates (faceted)
    random.seed(7)
    plates = [(-0.26, 1.5, 0.36, 0.2), (0.26, 1.5, 0.36, 0.2), (-0.2, 1.1, 0.45, 0.17), (0.2, 1.1, 0.45, 0.17), (0, 1.6, -0.36, 0.3), (0, 1.15, -0.42, 0.26)]
    for (x, y, z, r) in plates:
        prim('sphere', r, (x, y, z), scl=(1.2, 0.85, 0.5), col=DARK, seg=9, smooth=False, label='plate', displace=(0.05, 0.12, 15), rough=0.9)
    for sx, part in ((-1, 3), (1, 4)):
        prim('sphere', 0.3, (sx * 0.6, 1.76, 0.0), scl=(1.1, 0.7, 1.05), part=part, col=DARK, seg=9, smooth=False, label='boulder', displace=(0.06, 0.12, 16), rough=0.9)
        prim('sphere', 0.25, (sx * 0.64, 0.55, 0.36), scl=(1.1, 1.0, 1.15), part=part, col=DARK, seg=9, smooth=False, label='stonefist', displace=(0.06, 0.1, 17), rough=0.9)
        for k in range(4):
            prim('cone', (0.07, 0.2), (sx * 0.64 + (k - 1.5) * 0.12, 0.55, 0.68), rot=(math.pi / 2, 0, 0), part=part, col=DARK, seg=5, smooth=False, label='knucklespike')
    for sx, part in ((-1, 1), (1, 2)):
        prim('sphere', 0.22, (sx * 0.29, 0.5, 0.2), scl=(1, 1.2, 0.6), part=part, col=DARK, seg=9, smooth=False, label='kneerock', displace=(0.04, 0.1, 18), rough=0.9)
    # molten cracks + glowing core
    for k in range(22):
        a = random.uniform(-1.2, 1.2); y = random.uniform(0.95, 1.7)
        prim('box', (random.uniform(0.15, 0.35), 0.03, 0.03), (math.sin(a) * 0.47, y, math.cos(a) * 0.4), rot=(0, a, random.uniform(-1, 1)), col=LAVA, emit=8.0, label='crack')
    for sx, part in ((-1, 3), (1, 4)):
        for k in range(5):
            prim('box', (0.03, random.uniform(0.15, 0.3), 0.03), (sx * (0.7 + random.uniform(-0.05, 0.05)), random.uniform(0.75, 1.35), 0.12 + random.uniform(0, 0.12)), rot=(0, 0, random.uniform(-0.6, 0.6)), part=part, col=LAVA, emit=8.0, label='armcrack')
    prim('sphere', 0.14, (0, 1.42, 0.52), col='#ffb03a', emit=16.0, seg=14, label='core')
    prim('torus', (0.17, 0.035), (0, 1.42, 0.52), rot=(math.pi / 2, 0, 0), col=DARK, seg=9, smooth=False, label='coreframe')
    return export('boss_titan', budget=22000)


# ───────────────────────── scenery ─────────────────────────
def build_car():
    begin('car_wreck')
    BODY, BURNT, GLASS, TYRE = '#ffffff', '#2a2624', '#1a2430', '#151515'
    prim('box', (1.9, 0.62, 4.3), (0, 0.62, 0), col=BODY, mask=1, round=0.12, label='body', displace=(0.05, 0.4, 21), rough=0.55, metal=0.3)
    prim('box', (1.7, 0.55, 2.1), (0, 1.17, -0.25), col=BODY, mask=1, round=0.14, label='cabin', displace=(0.06, 0.4, 22), rough=0.55, metal=0.3)
    for sx in (-1, 1):
        prim('box', (0.02, 0.38, 1.7), (sx * 0.86, 1.2, -0.25), col=GLASS, rough=0.05, metal=0.4, label='window')
    prim('box', (1.5, 0.42, 0.02), (0, 1.18, 0.83), rot=(-0.45, 0, 0), col=GLASS, rough=0.05, metal=0.4, label='windshield')
    prim('box', (1.85, 0.05, 1.3), (0, 0.96, 1.4), rot=(0.25, 0, 0.06), col=BURNT, label='hood', displace=(0.06, 0.3, 23))
    for z in (-1.35, 1.35):
        for sx in (-1, 1):
            prim('cyl', (0.36, 0.36, 0.26), (sx * 0.88, 0.36, z), rot=(0, 0, math.pi / 2), col=TYRE, seg=14, rough=0.9, label='tyre')
            prim('cyl', (0.2, 0.2, 0.28), (sx * 0.88, 0.36, z), rot=(0, 0, math.pi / 2), col='#55585e', seg=10, metal=0.7, rough=0.4, label='rim')
    for sx in (-1, 1):
        prim('box', (0.32, 0.14, 0.04), (sx * 0.62, 0.72, 2.15), col='#fff2c0', emit=0.4, label='headlight')
        prim('box', (0.3, 0.12, 0.04), (sx * 0.65, 0.75, -2.15), col='#c01010', emit=0.6, label='taillight')
    prim('box', (1.95, 0.18, 0.12), (0, 0.38, 2.18), col='#2c2c30', metal=0.6, round=0.03, label='bumper')
    prim('box', (1.95, 0.18, 0.12), (0, 0.38, -2.18), col='#2c2c30', metal=0.6, round=0.03, label='bumper2')
    for k in range(6):
        prim('sphere', random.uniform(0.15, 0.3), (random.uniform(-0.8, 0.8), 0.95, random.uniform(-1.8, 1.8)), scl=(1.4, 0.3, 1.4), col=BURNT, seg=8, label='scorch')
    return export('car_wreck', budget=5000)


def build_tower():
    begin('bridge_tower')
    CON, DARK, RED = '#b7b3aa', '#6e6a64', '#c2412d'
    for sx in (-1, 1):
        # tapered pylon legs with setbacks
        for k, (y0, y1, w) in enumerate(((-12, 8, 2.2), (8, 20, 1.8), (20, 30, 1.45))):
            prim('box', (w, y1 - y0, w * 1.25), (sx * 11.2, (y0 + y1) / 2, 0), col=CON, bevel=0.06, rough=0.85, label='pylon')
            prim('box', (w + 0.2, 0.35, w * 1.25 + 0.2), (sx * 11.2, y1, 0), col=DARK, bevel=0.04, rough=0.8, label='ledge')
        for y in range(-8, 28, 3):
            prim('box', (0.1, 1.6, 0.05), (sx * 11.2 - sx * 0.0, y, 1.4), col=DARK, label='groove')
        prim('cone', (1.0, 2.2), (sx * 11.2, 31.3, 0), col=RED, seg=4, smooth=False, rough=0.5, label='cap')
        prim('sphere', 0.22, (sx * 11.2, 32.5, 0), col='#ff3020', emit=8.0, seg=8, label='beacon')
    # portal beams + arches
    for y, h in ((17.5, 1.4), (27.5, 1.6)):
        prim('box', (21.0, h, 1.6), (0, y, 0), col=CON, bevel=0.06, rough=0.85, label='beam')
        for k in range(-4, 5):
            prim('box', (0.12, h * 0.6, 0.05), (k * 2.2, y, 0.82), col=DARK, label='panel')
    # gothic arch under the lower beam
    pts = []
    for i in range(13):
        t = i / 12 * math.pi
        pts.append((math.cos(t) * 9.8, 13.2 + math.sin(t) * 3.4, 0))
    skin(pts, [(i, i + 1) for i in range(12)], [(0.45, 0.6)] * 13, 0, 0, CON, sub=1, label='arch')
    return export('bridge_tower', budget=6000)


def build_all():
    out = {}
    out['soldier'] = build_soldier()
    out.update(zombie_variants())
    out['brute'] = build_brute()
    out['boss_warlord'] = build_warlord()
    out['boss_abom'] = build_abomination()
    out['boss_titan'] = build_titan()
    out['car_wreck'] = build_car()
    out['bridge_tower'] = build_tower()
    return out


if __name__ == '__main__' and '--' in sys.argv:
    print(build_all())
