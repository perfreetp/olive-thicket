# -*- coding: utf-8 -*-
"""裁剪放大截图区域并采样颜色：python tools/zoom.py <src> <x0,y0,x1,y1> <scale> <out>"""
import sys
from PIL import Image

src, box_s, scale_s, out = sys.argv[1], sys.argv[2], int(sys.argv[3]), sys.argv[4]
box = tuple(int(v) for v in box_s.split(','))
im = Image.open(src).convert('RGB')
print('src', src, im.size)
c = im.crop(box)
c = c.resize((c.width * scale_s, c.height * scale_s), Image.LANCZOS)
c.save(out)
print('saved', out, c.size)

px = im.load()
# 在裁剪区内找最暗的若干像素与平均色
xs = range(box[0], box[2], 2); ys = range(box[1], box[3], 2)
dark = []
tot = [0, 0, 0]; n = 0
for y in ys:
    for x in xs:
        r, g, b = px[x, y]
        tot[0] += r; tot[1] += g; tot[2] += b; n += 1
        if r + g + b < 240:
            dark.append((r + g + b, x, y, r, g, b))
dark.sort()
print('avg color in box', [round(v / n) for v in tot])
print('darkest 12:', dark[:12])
