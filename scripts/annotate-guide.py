# usage: annotate.py src dst crop(x0,y0,x1,y1) [blur:x0,y0,x1,y1 ...] [mark:N,x,y,w,h ...]
# coordinates in source pixels; marks drawn as red rounded boxes with a number badge
import sys
from PIL import Image, ImageDraw, ImageFilter, ImageFont
src, dst, crop = sys.argv[1], sys.argv[2], tuple(map(int, sys.argv[3].split(',')))
im = Image.open(src).convert('RGB')
for a in sys.argv[4:]:
    kind, v = a.split(':')
    n = list(map(int, v.split(',')))
    if kind == 'blur':
        box = tuple(n)
        im.paste(im.crop(box).filter(ImageFilter.GaussianBlur(14)), box[:2])
d = ImageDraw.Draw(im)
try:
    font = ImageFont.truetype('/System/Library/Fonts/Supplemental/Arial Bold.ttf', 22)
except Exception:
    font = ImageFont.load_default()
for a in sys.argv[4:]:
    kind, v = a.split(':')
    if kind != 'mark':
        continue
    num, x, y, w, h = map(int, v.split(','))
    d.rounded_rectangle((x, y, x + w, y + h), radius=10, outline=(230, 30, 30), width=4)
    cx, cy, r = x - 4, y - 4, 17
    d.ellipse((cx - r, cy - r, cx + r, cy + r), fill=(230, 30, 30))
    d.text((cx, cy), str(num), fill='white', font=font, anchor='mm')
im.crop(crop).save(dst, optimize=True)
