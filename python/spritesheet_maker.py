#!/usr/bin/env python3
"""
make_spritesheets.py - pack PNG frames into horizontal spritesheets.

Frames are sorted in natural order (frame2 before frame10), packed left to
right on a transparent canvas, and split into several sheets of N frames each.
Output names look like:  spritesheet_<TITLE>_1.png, spritesheet_<TITLE>_2.png ...

TWO WAYS TO USE IT

1) One model: point it at a folder of frames. The sheets are named after the
   folder (or after --title, if you give one).
     python make_spritesheets.py frames/crossbow --per-sheet 7
     python make_spritesheets.py frames/crossbow --title xbow --per-sheet 7

2) Many models at once: point it at a folder that contains one subfolder per
   model. Each subfolder becomes its own model, titled after the folder name,
   and every model uses the same settings.
     python make_spritesheets.py gifframes --per-sheet 7
   (This mode turns on by itself when the folder has no PNGs of its own but its
   subfolders do. Add --subfolders to force it.)

Other examples
  python make_spritesheets.py gifframes --per-sheet 7 --dedupe
  python make_spritesheets.py gifframes --per-sheet 7 --frame-width 800 --colors 256

Requires:  pip install pillow
"""

import argparse
import hashlib
import re
import sys
from pathlib import Path

from PIL import Image

# Browsers / GPUs often refuse textures wider than this.
SAFE_SHEET_PX = 8192


class FrameError(Exception):
    """A problem with one model's frames (so a batch can carry on with the rest)."""


def natural_key(path):
    """Sort key so that frame2.png comes before frame10.png."""
    return [int(t) if t.isdigit() else t.lower() for t in re.split(r"(\d+)", path.name)]


def is_png(p):
    return p.is_file() and p.suffix.lower() == ".png"


def collect_frames(inputs):
    """Accept folders and/or individual PNG files; return a sorted list of PNGs."""
    frames = []
    for item in inputs:
        p = Path(item)
        if p.is_dir():
            frames.extend(f for f in p.iterdir() if is_png(f))
        elif is_png(p):
            frames.append(p)
        else:
            print(f"warning: skipping '{item}' (not a PNG file or folder)")
    return sorted(frames, key=natural_key)


def sanitize(title):
    """Keep the title safe for use in a filename."""
    return re.sub(r"[^A-Za-z0-9_-]+", "_", title).strip("_") or "model"


def frame_hash(path):
    """Fingerprint of a frame's pixels, used to spot identical frames."""
    with Image.open(path) as im:
        return hashlib.md5(im.convert("RGBA").tobytes()).hexdigest()


def load_frame(path, size, allow_resize):
    """Open a frame as RGBA, resizing it to `size` if needed."""
    img = Image.open(path).convert("RGBA")
    if img.size != size:
        if not allow_resize:
            raise FrameError(
                f"'{path.name}' is {img.size[0]}x{img.size[1]} but the first frame "
                f"is {size[0]}x{size[1]}. Fix the frame, or use --force-resize."
            )
        img = img.resize(size, Image.LANCZOS)
    return img


def quantize_rgba(sheet, colors):
    """Reduce to a palette (keeps transparency) for a much smaller PNG."""
    quant_enum = getattr(Image, "Quantize", Image)
    method = quant_enum.FASTOCTREE  # the only built-in method that supports alpha
    return sheet.quantize(colors=colors, method=method)


def remove_duplicates(frames):
    """Drop any frame whose pixels are identical to the frame before it."""
    kept, dropped, prev = [], [], None
    for f in frames:
        h = frame_hash(f)
        if h == prev:
            dropped.append(f)
        else:
            kept.append(f)
        prev = h
    return kept, dropped


def find_models(args, out_dir):
    """Return (list of (title, frames), is_batch)."""
    single_dir = Path(args.inputs[0]) if len(args.inputs) == 1 else None

    if single_dir and single_dir.is_dir():
        direct = [f for f in single_dir.iterdir() if is_png(f)]
        out_resolved = out_dir.resolve()
        subs = []
        for d in sorted((x for x in single_dir.iterdir() if x.is_dir()), key=natural_key):
            if d.name.startswith(".") or d.resolve() == out_resolved:
                continue
            pngs = sorted((f for f in d.iterdir() if is_png(f)), key=natural_key)
            if pngs:
                subs.append((sanitize(d.name), pngs))

        if args.subfolders or (not direct and subs):
            if not subs:
                sys.exit(f"error: no subfolders containing PNG frames found in '{single_dir}'")
            if direct:
                print(f"note: ignoring {len(direct)} PNG(s) directly in '{single_dir.name}' "
                      f"(--subfolders is on)")
            if args.title:
                print("note: --title is ignored in subfolder mode; each folder's name is used")
            seen = {}
            for title, _ in subs:
                if title in seen:
                    sys.exit(f"error: two folders both become the title '{title}'. Rename one.")
                seen[title] = True
            return subs, True

    # single model
    if args.title:
        title = sanitize(args.title)
    elif single_dir and single_dir.is_dir():
        title = sanitize(single_dir.resolve().name)  # name it after the folder
    else:
        sys.exit("error: --title is required when you give a list of PNG files")
    frames = collect_frames(args.inputs)
    if not frames:
        sys.exit("error: no PNG frames found")
    return [(title, frames)], False


def build_model(title, frames, args, out_dir, verbose):
    """Pack one model's frames into sheets. Returns a result dict."""
    if args.dedupe:
        frames, dropped = remove_duplicates(frames)
        if dropped:
            print(f"  --dedupe removed {len(dropped)} duplicate frame(s) "
                  f"(e.g. {dropped[0].name})")

    with Image.open(frames[0]) as first:
        size = first.size
    force_resize = args.force_resize
    if args.frame_width and args.frame_width != size[0]:
        ratio = args.frame_width / size[0]
        size = (args.frame_width, max(1, round(size[1] * ratio)))
        force_resize = True  # frames are being deliberately resized

    per_sheet = args.per_sheet or len(frames)
    fw, fh = size
    chunks = [frames[s:s + per_sheet] for s in range(0, len(frames), per_sheet)]
    print(f"{title}: {len(frames)} frames at {fw}x{fh}, "
          f"{per_sheet} per sheet -> {len(chunks)} sheet(s)")

    written, saved_paths, total_kb, widest = [], [], 0.0, 0
    for chunk_no, chunk in enumerate(chunks):
        sheet = Image.new("RGBA", (fw * len(chunk), fh), (0, 0, 0, 0))  # transparent
        try:
            for i, path in enumerate(chunk):
                sheet.paste(load_frame(path, size, force_resize), (i * fw, 0))
        except FrameError:
            for done in saved_paths:  # don't leave half a model behind
                done.unlink(missing_ok=True)
            raise

        if args.colors:
            sheet = quantize_rgba(sheet, args.colors)

        name = f"spritesheet_{title}_{args.start_index + chunk_no}.png"
        out_path = out_dir / name
        sheet.save(out_path, optimize=True)
        saved_paths.append(out_path)

        kb = out_path.stat().st_size / 1024
        total_kb += kb
        widest = max(widest, sheet.width)
        if verbose:
            print(f"  {name}: {len(chunk)} frames, {sheet.width}x{sheet.height}, {kb:,.0f} KB")
        written.append((name, len(chunk)))

    # Check the seams: the last frame of one sheet vs the first frame of the next.
    seam_dupes = []
    if not args.dedupe:
        for a, b in zip(chunks, chunks[1:]):
            if frame_hash(a[-1]) == frame_hash(b[0]):
                seam_dupes.append((a[-1].name, b[0].name))

    return {"title": title, "frames": len(frames), "written": written,
            "total_kb": total_kb, "widest": widest, "seam_dupes": seam_dupes}


def print_config(results):
    """The block to paste into config.js, printed last so it doesn't get buried."""
    bar = "=" * 64
    print("\n" + bar)
    print("COPY INTO config.js (inside Config.models = [ ... ]):")
    print(bar)
    for r in results:
        print(f"  // {r['title']}")
        print("  [")
        for i, (name, count) in enumerate(r["written"]):
            extra = ", offsetX: 0, offsetY: 0, scale: 1" if i == 0 else ""
            comma = "," if i < len(r["written"]) - 1 else ""
            print(f'    {{ file: "{name}", frames: {count}{extra} }}{comma}')
        print("  ],")
        print()
    print(bar)


def main():
    ap = argparse.ArgumentParser(
        description="Pack PNG frames into transparent horizontal spritesheets."
    )
    ap.add_argument("inputs", nargs="+",
                    help="a folder of PNGs, a folder of subfolders (one per model), "
                         "or a list of PNG files")
    ap.add_argument("-t", "--title",
                    help="name used in the output files: spritesheet_<TITLE>_<n>.png "
                         "(defaults to the folder's name; ignored in subfolder mode)")
    ap.add_argument("-n", "--per-sheet", type=int, default=0,
                    help="frames per spritesheet (default: all frames in one sheet)")
    ap.add_argument("-o", "--output", default="spritesheets",
                    help="output folder (default: ./spritesheets)")
    ap.add_argument("-s", "--subfolders", action="store_true",
                    help="treat each subfolder of the input folder as a separate model")
    ap.add_argument("--start-index", type=int, default=1,
                    help="number of the first sheet (default: 1)")
    ap.add_argument("--frame-width", type=int, default=0,
                    help="downscale every frame to this width, keeping the aspect ratio "
                         "(smaller files and sheets)")
    ap.add_argument("--colors", type=int, default=0,
                    help="reduce to this many colors, 2-256, for much smaller files "
                         "(try 256; leave off for full quality)")
    ap.add_argument("--dedupe", action="store_true",
                    help="drop any frame that is pixel-identical to the one before it "
                         "(fixes repeated frames at the start of a sheet)")
    ap.add_argument("--force-resize", action="store_true",
                    help="stretch frames that differ in size from the first one instead of erroring")
    ap.add_argument("-v", "--verbose", action="store_true",
                    help="print every sheet (on by default for a single model)")
    args = ap.parse_args()

    if args.per_sheet < 0:
        sys.exit("error: --per-sheet must be 0 or more")
    if args.colors and not 2 <= args.colors <= 256:
        sys.exit("error: --colors must be between 2 and 256")

    out_dir = Path(args.output)
    models, is_batch = find_models(args, out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    verbose = args.verbose or not is_batch

    if is_batch:
        print(f"Found {len(models)} model folder(s): " + ", ".join(t for t, _ in models) + "\n")

    results, failures = [], []
    for title, frames in models:
        try:
            results.append(build_model(title, frames, args, out_dir, verbose))
        except FrameError as e:
            if not is_batch:
                sys.exit(f"error: {e}")
            failures.append((title, str(e)))
            print(f"{title}: FAILED - {e}")

    # ---- summary: warnings first, config block last ----
    if is_batch and results:
        print("\nSummary:")
        for r in results:
            print(f"  {r['title']}: {r['frames']} frames, {len(r['written'])} sheet(s), "
                  f"{r['total_kb'] / 1024:,.1f} MB")
        grand = sum(r["total_kb"] for r in results) / 1024
        print(f"  total: {grand:,.1f} MB")

    wide = [r for r in results if r["widest"] > SAFE_SHEET_PX]
    if wide:
        print(f"\nwarning: these have sheets wider than {SAFE_SHEET_PX}px, which many "
              f"GPUs/browsers won't draw. Use fewer frames per sheet or --frame-width:")
        for r in wide:
            print(f"  {r['title']} (widest sheet {r['widest']}px)")

    seams = [r for r in results if r["seam_dupes"]]
    if seams:
        print("\nwarning: identical frames found where sheets meet "
              "(duplicates in your source frames; re-run with --dedupe to drop them):")
        for r in seams:
            for last, first in r["seam_dupes"]:
                print(f"  {r['title']}: {last} == {first}")

    if failures:
        print("\nthese models were skipped:")
        for title, msg in failures:
            print(f"  {title}: {msg}")

    if results:
        print_config(results)
    elif failures:
        sys.exit(1)


if __name__ == "__main__":
    main()
