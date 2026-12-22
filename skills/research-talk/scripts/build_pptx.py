"""research-talk · step 2: build a native, editable PowerPoint from extract.json.

Text, boxes, table cells and bars are native shapes; equations, plots, wiring and clipped pieces are
transparent PNGs. Every click stop becomes one click in PowerPoint's animation sequence (fade / wipe
entrances, fade exits) with the delays measured from the original timeline. Root-timeline audio
(demo clips) is embedded as audio and played inside its step, with an optional moving playhead.

usage: python3 build_pptx.py --extract <dir> --out <deck.pptx> [--config <json>] [--debug-static <debug.pptx>]
  --debug-static also writes one static slide per click state, for checking layout with LibreOffice.
"""
import argparse
import json
import re
from pathlib import Path

from lxml import etree
from PIL import Image
from pptx import Presentation
from pptx.dml.color import RGBColor
from pptx.enum.dml import MSO_LINE
from pptx.enum.shapes import MSO_CONNECTOR, MSO_SHAPE
from pptx.enum.text import MSO_ANCHOR, PP_ALIGN
from pptx.opc.constants import RELATIONSHIP_TYPE as RT
from pptx.oxml.ns import qn
from pptx.util import Emu, Pt

ap = argparse.ArgumentParser()
ap.add_argument("--extract", required=True)
ap.add_argument("--out", required=True)
ap.add_argument("--config")
ap.add_argument("--debug-static")
A = ap.parse_args()
EXT = Path(A.extract)
X = json.loads((EXT / "extract.json").read_text())
CFG = json.loads(Path(A.config).read_text()) if A.config else {}
STILL = CFG.get("mode") in ("guided", "static")
PROJ = Path(X["project"])
IMG = EXT / "img"
CACHE = EXT / "cache"
CACHE.mkdir(exist_ok=True)
GROUND = RGBColor.from_string(X["background"].lstrip("#").upper())
E = 6350  # EMU per px (1920 px = 13.333 in)
FONT = {k.lower(): v for k, v in {"default": "Calibri", "monospace": "Consolas", **CFG.get("fonts", {})}.items()}


def px(v):
    return Emu(int(round(v * E)))


def rgba(s):
    m = re.match(r"rgba?\(([^)]+)\)", s or "")
    if not m:
        return None, 0.0
    p = [float(v) for v in m.group(1).replace("/", ",").split(",")]
    a = p[3] if len(p) > 3 else 1.0
    return RGBColor(int(p[0]), int(p[1]), int(p[2])), a


def set_alpha(fill_el, a):
    if a >= 0.999:
        return
    clr = fill_el.find(qn("a:srgbClr"))
    if clr is not None:
        al = etree.SubElement(clr, qn("a:alpha"))
        al.set("val", str(int(a * 100000)))


def font_of(ff):
    fams = [f.strip().strip('"').strip("'").lower() for f in ff.split(",")]
    for f in fams:
        if f in FONT:
            return FONT[f]
    if any("mono" in f or f in ("monospace", "courier", "consolas") for f in fams):
        return FONT.get("monospace", "Consolas")
    return FONT.get("default", "Calibri")


def strip_style(shape):
    st = shape._element.find(qn("p:style"))
    if st is not None:
        shape._element.remove(st)


# ---------------------------------------------------------------- shapes
def add_text(slide, d, name):
    x, y, w, h = d["bbox"]
    single = h < 1.6 * d["lh"]
    width = w + 6 if single else w + 4
    left = x - 3 if single else x - 2
    tb = slide.shapes.add_textbox(px(left), px(y), px(width), px(max(h, d["lh"])))
    tb.name = name
    tf = tb.text_frame
    tf.word_wrap = not single
    tf.auto_size = None
    for side in ("margin_left", "margin_right", "margin_top", "margin_bottom"):
        setattr(tf, side, 0)
    tf.vertical_anchor = MSO_ANCHOR.MIDDLE if (d.get("flexCenter") or d.get("parentCenter")) else MSO_ANCHOR.TOP
    p = tf.paragraphs[0]
    al = d["align"]
    if d.get("justify") == "center" or al == "center":
        p.alignment = PP_ALIGN.CENTER
    elif al in ("right", "end"):
        p.alignment = PP_ALIGN.RIGHT
    else:
        p.alignment = PP_ALIGN.LEFT
    p.line_spacing = Pt(d["lh"] / 2)
    for r in d["runs"]:
        if r.get("br"):
            p.add_line_break()
            continue
        run = p.add_run()
        run.text = r["t"]
        f = run.font
        f.name = font_of(r["ff"])
        # PowerPoint shrinks super/subscripts itself: give it the parent size
        f.size = Pt((r["fs"] / 0.62 if r["va"] else r["fs"]) / 2)
        f.bold = r["fw"] >= 600
        f.italic = r["it"]
        f.underline = r["ul"]
        col, a = rgba(r["color"])
        if col is not None:
            f.color.rgb = col
            set_alpha(run._r.find(qn("a:rPr")).find(qn("a:solidFill")), a * d["opacity"])
        rpr = run._r.get_or_add_rPr()
        if r["st"]:
            rpr.set("strike", "sngStrike")
        if r["va"] == "sup":
            rpr.set("baseline", "30000")
        elif r["va"] == "sub":
            rpr.set("baseline", "-25000")
        if r.get("ls"):
            rpr.set("spc", str(int(r["ls"] * 0.5 * 100)))
        # East-Asian / complex-script font follows the Latin one
        for tag in ("a:ea", "a:cs"):
            el = rpr.find(qn(tag))
            if el is None:
                el = etree.SubElement(rpr, qn(tag))
            el.set("typeface", f.name)
    return [tb]


def add_rect(slide, d, name):
    x, y, w, h = d["bbox"]
    out = []
    bs = d["borders"]
    uniform = all(abs(b["w"] - bs[0]["w"]) < 0.01 and b["c"] == bs[0]["c"] and b["st"] == bs[0]["st"] for b in bs)
    kind = MSO_SHAPE.ROUNDED_RECTANGLE if d["radius"] > 0.5 else MSO_SHAPE.RECTANGLE
    shp = slide.shapes.add_shape(kind, px(x), px(y), px(w), px(h))
    strip_style(shp)
    shp.name = name
    if kind == MSO_SHAPE.ROUNDED_RECTANGLE:
        shp.adjustments[0] = min(0.5, d["radius"] / max(1, min(w, h)))
    col, a = rgba(d["bg"])
    if col is not None and a > 0.001:
        shp.fill.solid()
        shp.fill.fore_color.rgb = col
        set_alpha(shp._element.spPr.find(qn("a:solidFill")), a * d["opacity"])
    else:
        shp.fill.background()
    if uniform and bs[0]["w"] > 0 and bs[0]["st"] != "none":
        c, ca = rgba(bs[0]["c"])
        shp.line.color.rgb = c
        shp.line.width = Pt(bs[0]["w"] / 2)
        set_alpha(shp._element.spPr.find(qn("a:ln")).find(qn("a:solidFill")), ca * d["opacity"])
        if bs[0]["st"] == "dashed":
            shp.line.dash_style = MSO_LINE.DASH
    else:
        shp.line.fill.background()
    out.append(shp)
    if not uniform:
        segs = [(x, y, x + w, y), (x + w, y, x + w, y + h), (x, y + h, x + w, y + h), (x, y, x, y + h)]
        for b, (x1, y1, x2, y2) in zip(bs, segs):
            if b["w"] <= 0 or b["st"] == "none":
                continue
            off = b["w"] / 2
            if y1 == y2:
                y1 = y2 = y1 + (off if y1 == y else -off)
            else:
                x1 = x2 = x1 + (off if x1 == x else -off)
            ln = slide.shapes.add_connector(MSO_CONNECTOR.STRAIGHT, px(x1), px(y1), px(x2), px(y2))
            strip_style(ln)
            c, ca = rgba(b["c"])
            ln.line.color.rgb = c
            ln.line.width = Pt(b["w"] / 2)
            if b["st"] == "dashed":
                ln.line.dash_style = MSO_LINE.DASH
            ln.name = name + " border"
            out.append(ln)
    return out


def picture(slide, path, d, name):
    x, y, w, h = d["bbox"]
    pic = slide.shapes.add_picture(str(path), px(x), px(y), px(w), px(h))
    pic.name = name
    if d["opacity"] < 0.999:
        blip = pic._element.blipFill.find(qn("a:blip"))
        am = etree.SubElement(blip, qn("a:alphaModFix"))
        am.set("amt", str(int(d["opacity"] * 100000)))
    return [pic]


def add_img(slide, d, name):
    src = PROJ / d["src"]
    x, y, w, h = d["bbox"]
    if d.get("pixelated"):
        im = Image.open(src)
        k = max(1, int(round(2 * w / im.width)))
        if k > 1:
            dst = CACHE / f"{src.stem}_x{k}.png"
            if not dst.exists():
                im.resize((im.width * k, im.height * k), Image.NEAREST).save(dst)
            src = dst
    return picture(slide, src, d, name)


def add_unit(slide, u, st):
    d = st["d"]
    label = u["id"] or u["cls"] or u["kind"]
    txt = "".join(r.get("t", " ") for r in d.get("runs", []))[:28]
    name = f"{u['kind']} · {txt or label}".strip()
    if u["kind"] == "text":
        return add_text(slide, d, name)
    if u["kind"] == "rect":
        return add_rect(slide, d, name)
    if u["kind"] == "img":
        return add_img(slide, d, name)
    return picture(slide, IMG / d["png"], d, name)


# ---------------------------------------------------------------- animation xml
P = 'xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"'


class Ids:
    def __init__(self):
        self.n = 2

    def __call__(self):
        self.n += 1
        return self.n


def tgt(spid):
    return f'<p:tgtEl><p:spTgt spid="{spid}"/></p:tgtEl>'


def vis(nid, spid, val, delay=0):
    return (f'<p:set><p:cBhvr><p:cTn id="{nid()}" dur="1" fill="hold"><p:stCondLst><p:cond delay="{delay}"/></p:stCondLst></p:cTn>'
            f'{tgt(spid)}<p:attrNameLst><p:attrName>style.visibility</p:attrName></p:attrNameLst></p:cBhvr>'
            f'<p:to><p:strVal val="{val}"/></p:to></p:set>')


WIPES = {"wipeLeft": (8, "wipe(left)"), "wipeRight": (2, "wipe(right)"), "wipeUp": (4, "wipe(down)"), "wipeDown": (1, "wipe(up)")}


def effect(nid, e, node):
    ms = int(e["delay"] * 1000)
    spid, kind = e["spid"], e["type"]
    head = lambda pid, cls, sub: (f'<p:par><p:cTn id="{nid()}" presetID="{pid}" presetClass="{cls}" presetSubtype="{sub}" fill="hold" grpId="0" nodeType="{node}">'
                                  f'<p:stCondLst><p:cond delay="{ms}"/></p:stCondLst><p:childTnLst>')
    tail = "</p:childTnLst></p:cTn></p:par>"
    if kind == "fadeIn":
        return head(10, "entr", 0) + vis(nid, spid, "visible") + \
            f'<p:animEffect transition="in" filter="fade"><p:cBhvr><p:cTn id="{nid()}" dur="400"/>{tgt(spid)}</p:cBhvr></p:animEffect>' + tail
    if kind in WIPES:  # wipe(<side>) names the side the reveal starts from; wipeUp = grows upward = from the bottom
        sub, flt = WIPES[kind]
        return head(22, "entr", sub) + vis(nid, spid, "visible") + \
            f'<p:animEffect transition="in" filter="{flt}"><p:cBhvr><p:cTn id="{nid()}" dur="{int(e.get("dur", 0.5) * 1000)}"/>{tgt(spid)}</p:cBhvr></p:animEffect>' + tail
    if kind == "zoom":  # PowerPoint "Zoom": width/height from <scale>× to their own size, with a fade
        dur, k = int(e.get("dur", 0.5) * 1000), e.get("from", 0.5)
        sc = lambda a: (f'<p:anim calcmode="lin" valueType="num"><p:cBhvr><p:cTn id="{nid()}" dur="{dur}" fill="hold"/>{tgt(spid)}'
                        f'<p:attrNameLst><p:attrName>{a}</p:attrName></p:attrNameLst></p:cBhvr><p:tavLst>'
                        f'<p:tav tm="0"><p:val><p:strVal val="#{a}*{k}"/></p:val></p:tav><p:tav tm="100000"><p:val><p:strVal val="#{a}"/></p:val></p:tav>'
                        f'</p:tavLst></p:anim>')
        return head(53, "entr", 16) + vis(nid, spid, "visible") + sc("ppt_w") + sc("ppt_h") + \
            f'<p:animEffect transition="in" filter="fade"><p:cBhvr><p:cTn id="{nid()}" dur="{dur}"/>{tgt(spid)}</p:cBhvr></p:animEffect>' + tail
    if kind == "appear":
        return head(1, "entr", 0) + vis(nid, spid, "visible") + tail
    if kind == "type":  # typewriter: Appear, iterated by letter (ms between letters from config typeSpeed, chars/s)
        per = max(5, int(1000 / float(CFG.get("typeSpeed", 30))))
        return (f'<p:par><p:cTn id="{nid()}" presetID="1" presetClass="entr" presetSubtype="0" fill="hold" grpId="0" nodeType="{node}">'
                f'<p:stCondLst><p:cond delay="{ms}"/></p:stCondLst><p:iterate type="lt"><p:tmAbs val="{per}"/></p:iterate><p:childTnLst>'
                + vis(nid, spid, "visible") + tail)
    if kind == "fadeOut":
        return head(10, "exit", 0) + \
            f'<p:animEffect transition="out" filter="fade"><p:cBhvr><p:cTn id="{nid()}" dur="300"/>{tgt(spid)}</p:cBhvr></p:animEffect>' + \
            vis(nid, spid, "hidden", 299) + tail
    if kind == "vanish":
        return head(1, "exit", 0) + vis(nid, spid, "hidden") + tail
    if kind == "motion":
        ease = e.get("ease", 0)
        return (f'<p:par><p:cTn id="{nid()}" presetID="0" presetClass="path" presetSubtype="0" accel="{ease}" decel="{ease}" fill="hold" grpId="1" nodeType="{node}">'
                f'<p:stCondLst><p:cond delay="{ms}"/></p:stCondLst><p:childTnLst>'
                f'<p:animMotion origin="layout" path="M 0 0 L {e["dx"]:.5f} {e.get("dy", 0):.5f} E" pathEditMode="relative" ptsTypes="AA">'
                f'<p:cBhvr><p:cTn id="{nid()}" dur="{int(e["dur"] * 1000)}" fill="hold"/>{tgt(spid)}'
                f'<p:attrNameLst><p:attrName>ppt_x</p:attrName><p:attrName>ppt_y</p:attrName></p:attrNameLst></p:cBhvr>'
                f'<p:rCtr x="0" y="0"/></p:animMotion>' + tail)
    if kind == "play":
        return (f'<p:par><p:cTn id="{nid()}" presetID="1" presetClass="mediacall" presetSubtype="0" fill="hold" nodeType="{node}">'
                f'<p:stCondLst><p:cond delay="{ms}"/></p:stCondLst><p:childTnLst>'
                f'<p:cmd type="call" cmd="playFrom(0.0)"><p:cBhvr><p:cTn id="{nid()}" dur="{int(e["dur"] * 1000)}" fill="hold"/>{tgt(spid)}</p:cBhvr></p:cmd>' + tail)
    raise ValueError(kind)


def timing_xml(groups, media):
    nid = Ids()
    seq = []
    for k, effs in enumerate(groups):
        if not effs:
            effs = []
        auto = k == 0
        cond = '<p:cond delay="indefinite"/>' + ('<p:cond evt="onBegin" delay="0"><p:tn val="2"/></p:cond>' if auto else "")
        inner = "".join(effect(nid, e, ("afterEffect" if auto else "clickEffect") if i == 0 else "withEffect") for i, e in enumerate(effs))
        if not inner:
            continue
        seq.append(f'<p:par><p:cTn id="{nid()}" fill="hold"><p:stCondLst>{cond}</p:stCondLst><p:childTnLst>'
                   f'<p:par><p:cTn id="{nid()}" fill="hold"><p:stCondLst><p:cond delay="0"/></p:stCondLst><p:childTnLst>'
                   f'{inner}</p:childTnLst></p:cTn></p:par></p:childTnLst></p:cTn></p:par>')
    mnodes = "".join(
        f'<p:audio><p:cMediaNode vol="80000"><p:cTn id="{nid()}" fill="hold" display="0"><p:stCondLst><p:cond delay="indefinite"/></p:stCondLst></p:cTn>'
        f'{tgt(spid)}</p:cMediaNode></p:audio>' for spid in media)
    return (f'<p:timing {P}><p:tnLst><p:par><p:cTn id="1" dur="indefinite" restart="never" nodeType="tmRoot"><p:childTnLst>'
            f'<p:seq concurrent="1" nextAc="seek"><p:cTn id="2" dur="indefinite" nodeType="mainSeq"><p:childTnLst>{"".join(seq)}</p:childTnLst></p:cTn>'
            f'<p:prevCondLst><p:cond evt="onPrev" delay="0"><p:tgtEl><p:sldTgt/></p:tgtEl></p:cond></p:prevCondLst>'
            f'<p:nextCondLst><p:cond evt="onNext" delay="0"><p:tgtEl><p:sldTgt/></p:tgtEl></p:cond></p:nextCondLst></p:seq>'
            f'{mnodes}</p:childTnLst></p:cTn></p:par></p:tnLst></p:timing>')


SPEAKER = CACHE / "speaker.png"
if not SPEAKER.exists():
    from PIL import ImageDraw
    im = Image.new("RGBA", (96, 96), (0, 0, 0, 0))
    dr = ImageDraw.Draw(im)
    dr.polygon([(14, 36), (34, 36), (56, 16), (56, 80), (34, 60), (14, 60)], fill=(46, 111, 176, 255))
    dr.arc((48, 26, 80, 70), -50, 50, fill=(46, 111, 176, 255), width=6)
    im.save(SPEAKER)


def add_audio(slide, wav, x, y, size):
    mv = slide.shapes.add_movie(str(wav), px(x), px(y), px(size), px(size), poster_frame_image=str(SPEAKER), mime_type="audio/wav")
    mv.name = f"audio · {wav.stem}"
    el = mv._element
    vf = el.find(".//" + qn("a:videoFile"))
    rid = vf.get(qn("r:link"))
    af = etree.Element(qn("a:audioFile"))
    af.set(qn("r:link"), rid)
    vf.addprevious(af)
    vf.getparent().remove(vf)
    slide.part.rels[rid]._reltype = RT.AUDIO
    return mv


def merge_states(units):
    """Join back-to-back states that render identically (e.g. an svg whose markup changed but whose pixels did not)."""
    for u in units:
        out = []
        for st in u["states"]:
            if out and not st.get("transient") and not out[-1].get("transient") and not st.get("motion") and st["from"] == out[-1]["to"] + 1 and json.dumps(st["d"], sort_keys=True) == json.dumps(out[-1]["d"], sort_keys=True):
                prev = out[-1]
                prev["to"] = st["to"]
                prev.pop("exitAt", None), prev.pop("delayOut", None)
                if "exitAt" in st:
                    prev["exitAt"], prev["delayOut"] = st["exitAt"], st["delayOut"]
                continue
            out.append(st)
        u["states"] = out


# ---------------------------------------------------------------- notes
def narration_notes(path):
    """A scene-based narration.json ({scenes:[{id, open?, items:[{say}|{clip}, f?]}]}) -> notes per stop."""
    N = json.loads(Path(path).read_text())
    out = {}
    for sc in N["scenes"]:
        notes, pending = [], []
        if sc.get("open"):
            notes.append("(title card)")
        for it in sc["items"]:
            if it.get("clip"):
                pending.append(f"[{it['clip']} audio plays]")
            if it.get("f") == 0:
                continue
            notes.append(" ".join(pending + [it.get("say", "")]).strip())
            pending = []
        out[sc["id"]] = notes
    return out


NOTES = {}
if CFG.get("notes"):
    p = Path(CFG["notes"])
    p = p if p.is_absolute() else PROJ / p
    data = json.loads(p.read_text())
    NOTES = narration_notes(p) if isinstance(data, dict) and "scenes" in data else data


# ---------------------------------------------------------------- build
def unit_entry(u):
    return {"wipe-left": "wipeLeft", "wipe-up": "wipeUp", "type": "type"}.get(u.get("entry", ""), "fadeIn")


def pages_of(sl):
    """config.splits: {sceneId: [stop index where a new page starts, ...]}; single-stop pages are static."""
    n = len(sl["stops"])
    if STILL:
        return [(n - 1, n - 1)]
    cuts = sorted(set(k for k in CFG.get("splits", {}).get(sl["id"], []) if 0 < k < n))
    bounds = [0] + cuts + [n]
    return [(bounds[i], bounds[i + 1] - 1) for i in range(len(bounds) - 1)]


def backdrop(opacity):
    r, g, b = GROUND
    return {"bbox": [0, 0, 1920, 1080], "bg": f"rgba({r},{g},{b},{opacity})", "radius": 0, "opacity": 1,
            "borders": [{"w": 0, "c": "rgb(0,0,0)", "st": "none"}] * 4}


def plan_swaps(units):
    """A unit that changes in place (a colour, lines added to an svg, a dim) is a state that exits as the next one enters.
    Fading one out while the other fades in dips through half-transparency; instead the brighter-or-equal new state fades
    in on top and the old one vanishes once it is covered, and a dimmer new state is just there under the old one,
    which fades out."""
    def iou(a, b):
        ax, ay, aw, ah = a; bx, by, bw, bh = b
        ix = max(0, min(ax + aw, bx + bw) - max(ax, bx)); iy = max(0, min(ay + ah, by + bh) - max(ay, by))
        u = aw * ah + bw * bh - ix * iy
        return ix * iy / u if u > 0 else 0
    for u in units:
        sts = u["states"]
        for a, b in zip(sts, sts[1:]):
            if a.get("exitAt") != b["from"] or a.get("exitKind") or b.get("entryKind") or a.get("transient") or b.get("transient"):
                continue
            if abs(b.get("delayIn", 0) - a.get("delayOut", 0)) > 0.15 or iou(a["d"]["bbox"], b["d"]["bbox"]) < 0.5:
                continue
            if b["d"].get("opacity", 1) < a["d"].get("opacity", 1) - 0.01:
                b["entryKind"] = "appear"
            else:
                a["exitKind"], a["delayOut"] = "vanish", round(b.get("delayIn", 0) + (b.get("entryDur", 0.4) if b.get("autoEntry") else 0.4), 2)


def add_page(prs, dbg, sl, k0, k1):
    sid, stops = sl["id"], sl["stops"]
    s = prs.slides.add_slide(prs.slide_layouts[6])
    s.background.fill.solid()
    s.background.fill.fore_color.rgb = GROUND
    groups = [[] for _ in range(k0, k1 + 1)]
    # a 1-stop page is a still (title / thank-you) unless "animateSingle": its entrance then plays on entry
    static = STILL or k1 == k0 and not CFG.get("animateSingle")
    ov = sl.get("overlay")
    if ov and not (k0 <= ov["stop"] <= k1):
        ov = None
    nshapes = 0
    placed_ov = False
    for u in sl["units"]:
        if ov and not placed_ov and u["ui"] >= ov["beforeUnit"]:
            placed_ov = True
            for shp in add_rect(s, backdrop(ov["opacity"]), "step-back backdrop"):
                groups[ov["stop"] - k0].append({"spid": shp.shape_id, "type": "fadeIn", "delay": ov["delay"]})
        for j, st in enumerate(u["states"]):
            if st["from"] > k1 or st["to"] < k0:
                continue
            nshapes += 1
            # explicit (motion hand-over) > config selectors > what the source tween looked like > fade
            cfg_kind = unit_entry(u)
            kind = st.get("entryKind") or (cfg_kind if cfg_kind != "fadeIn" else None) or st.get("autoEntry") or "fadeIn"
            if kind == "type" and j > 0:  # type only on the first appearance; later states of the same line (moved, dimmed) fade
                kind = "fadeIn"
            for shp in add_unit(s, u, st):
                if st["from"] >= k0 and not static and not u.get("chrome"):  # root chrome is always just there
                    eff = {"spid": shp.shape_id, "type": kind, "delay": st["delayIn"]}
                    if kind == st.get("autoEntry"):
                        eff["dur"] = st.get("entryDur", 0.5)
                        if kind == "zoom":
                            eff["from"] = st.get("zoomFrom", 0.5)
                    groups[st["from"] - k0].append(eff)
                    mv = st.get("motion")
                    if mv:
                        groups[st["from"] - k0].append({"spid": shp.shape_id, "type": "motion", "delay": mv["delay"], "dur": mv["dur"],
                                                        "dx": mv["dx"] / 1920, "dy": mv["dy"] / 1080, "ease": 30000})
                if st.get("exitAt") is not None and st["exitAt"] <= k1:
                    groups[st["exitAt"] - k0].append({"spid": shp.shape_id, "type": st.get("exitKind") or "fadeOut", "delay": st["delayOut"]})
    if ov and not placed_ov:
        for shp in add_rect(s, backdrop(ov["opacity"]), "step-back backdrop"):
            groups[ov["stop"] - k0].append({"spid": shp.shape_id, "type": "fadeIn", "delay": ov["delay"]})
    media = []
    heads = CFG.get("playheads", {})
    for c in ([] if STILL else sl.get("audio", [])):
        k = next((i for i, t in enumerate(stops) if t >= c["start"] - 1e-6), None)
        if k is None or not (k0 <= k <= k1):
            continue
        base = stops[k - 1] if k else 0
        dl = c["start"] - base
        au = add_audio(s, Path(c["src"]), 1940, 40 + 70 * len(media), 48)
        media.append(au.shape_id)
        groups[k - k0].append({"spid": au.shape_id, "type": "play", "delay": dl, "dur": c["dur"]})
        h = heads.get(c["id"])
        if h:
            ph = s.shapes.add_shape(MSO_SHAPE.RECTANGLE, px(h["x"]), px(h["y"]), px(h.get("w", 4)), px(h["h"]))
            strip_style(ph)
            ph.name = f"playhead · {c['id']}"
            ph.fill.solid()
            ph.fill.fore_color.rgb = RGBColor.from_string(h.get("color", "#2E6FB0").lstrip("#").upper())
            ph.line.fill.background()
            groups[k - k0] += [{"spid": ph.shape_id, "type": "appear", "delay": dl},
                               {"spid": ph.shape_id, "type": "motion", "delay": dl, "dur": c["dur"], "dx": h["dx"] / 1920},
                               {"spid": ph.shape_id, "type": "vanish", "delay": dl + c["dur"]}]
    for g in groups:
        if not g:
            continue
        m = min(e["delay"] for e in g)
        for e in g:
            e["delay"] = round(e["delay"] - m, 2)
        g.sort(key=lambda e: e["delay"])
    old = s._element.find(qn("p:timing"))
    if old is not None:
        s._element.remove(old)
    if any(groups) and not STILL:
        s._element.append(etree.fromstring(timing_xml(groups, media)))
    notes = (NOTES.get(sid) or sl.get("notes") or [])[0 if STILL else k0:k1 + 1]
    if any(notes):
        s.notes_slide.notes_text_frame.text = "\n\n".join(
            ("(auto) " if i == 0 else f"▶ click {i}: ") + n for i, n in enumerate(notes) if n)
    if dbg is not None:
        for k in range(k0, k1 + 1):
            ds = dbg.slides.add_slide(dbg.slide_layouts[6])
            ds.background.fill.solid()
            ds.background.fill.fore_color.rgb = GROUND
            done = False
            for u in sl["units"]:
                if ov and not done and k >= ov["stop"] and u["ui"] >= ov["beforeUnit"]:
                    done = True
                    add_rect(ds, backdrop(ov["opacity"]), "backdrop")
                for st in u["states"]:
                    if st["from"] <= k <= st["to"] and not st.get("transient"):
                        if st.get("motion"):  # static view shows where the move ends
                            st = {**st, "d": {**st["d"], "bbox": [st["d"]["bbox"][0] + st["motion"]["dx"], st["d"]["bbox"][1] + st["motion"]["dy"], *st["d"]["bbox"][2:]]}}
                        add_unit(ds, u, st)
    print(f"page {len(prs.slides._sldIdLst):2d} · {sid} stops {k0}-{k1}: {nshapes} shapes, {k1 - k0} clicks")


def main():
    prs = Presentation()
    prs.slide_width, prs.slide_height = Emu(12192000), Emu(6858000)
    dbg = None
    if A.debug_static:
        dbg = Presentation()
        dbg.slide_width, dbg.slide_height = prs.slide_width, prs.slide_height
    for sl in X["slides"]:
        merge_states(sl["units"])
        plan_swaps(sl["units"])
        for k0, k1 in pages_of(sl):
            add_page(prs, dbg, sl, k0, k1)
    prs.save(A.out)
    if dbg is not None:
        dbg.save(A.debug_static)
    print(f"→ {A.out} ({Path(A.out).stat().st_size / 1e6:.1f} MB, {len(prs.slides._sldIdLst)} slides)")


if __name__ == "__main__":
    main()
