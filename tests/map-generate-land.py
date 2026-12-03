#!/usr/bin/env python3
"""Build the offline SVG from World Atlas 2.0.2's land-50m.json, no extra packages.

Usage: python3 tests/map-generate-land.py land-50m.json public/map-land-50m.svg
"""
import json

import sys
from pathlib import Path

data = json.loads(Path(sys.argv[1]).read_text())
sx, sy = data["transform"]["scale"]
tx, ty = data["transform"]["translate"]
arcs = []
for arc in data["arcs"]:
    x = y = 0
    points = []
    for dx, dy in arc:
        x, y = x + dx, y + dy
        points.append((x * sx + tx, y * sy + ty))
    arcs.append(points)


def east_asia(p):
    lon, lat = p
    return 118 <= lon <= 150 and 20 <= lat <= 50


def area(points):
    return abs(sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(points, points[1:] + points[:1]))) / 2


def tolerance(point):
    return .018 if east_asia(point) else .123


def distance2(point, a, b):
    dx, dy = b[0] - a[0], b[1] - a[1]
    s = dx * dx + dy * dy
    pos = max(0, min(1, ((point[0] - a[0]) * dx + (point[1] - a[1]) * dy) / s)) if s else 0
    return (point[0] - a[0] - dx * pos) ** 2 + (point[1] - a[1] - dy * pos) ** 2


def simplify(points):
    if len(points) <= 4:
        return points
    stack = [(0, len(points) - 1)]
    kept = {0, len(points) - 1}
    while stack:
        left, right = stack.pop()
        score, best = 1.0, None
        for i in range(left + 1, right):
            p = points[i]
            value = distance2(p, points[left], points[right]) / tolerance(p)**2
            if value > score:
                score, best = value, i
        if best is not None:
            kept.add(best)
            stack += [(left, best), (best, right)]
    return [points[i] for i in sorted(kept)]


def ring_points(ring):
    points = []
    for index in ring:
        arc = arcs[index] if index >= 0 else arcs[~index][::-1]
        points.extend(arc[1:] if points else arc)
    return points


def fmt(value):
    return f"{value:.2f}".rstrip("0").rstrip(".") or "0"


def render(points):
    if len(points) < 4:
        return ""
    if area(points) < (.0008 if any(map(east_asia, points)) else .020):
        return ""
    if points[0] != points[-1]:
        points = points + points[:1]
    reduced = simplify(points)[:-1]
    if len(reduced) < 3:
        reduced = points[:-1]
    result = []
    for lon, lat in reduced:
        xy = f"{fmt(max(0, min(360, lon + 180)))},{fmt(max(0, min(180, 90 - lat)))}"
        if not result or result[-1] != xy:
            result.append(xy)
    if result[-1:] == result[:1]:
        result = result[:-1]
    return "M" + " ".join(result) + "Z" if len(result) >= 3 else ""


paths = []
for feature in data["objects"]["land"]["geometries"]:
    polygons = feature["arcs"] if feature["type"] == "MultiPolygon" else [feature["arcs"]]
    for polygon in polygons:
        rings = [render(ring_points(ring)) for ring in polygon]
        if rings and rings[0]:
            paths.extend(rings)
out = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 360 180" width="360" height="180"><title>Natural Earth land with equirectangular projection</title><path fill="#e5e8ce" fill-rule="evenodd" d="' + "".join(paths) + '"/></svg>\n'
Path(sys.argv[2]).write_text(out)
