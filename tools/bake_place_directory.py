#!/usr/bin/env python3
"""Build Parkville place labels from the UniMelb outlines and named OSM ways."""
import argparse
from collections import defaultdict
import json
from pathlib import Path
import re

from shapely import MultiLineString, LineString, Polygon, box, make_valid, transform, union_all
from shapely.geometry import shape
from shapely.ops import linemerge
from shapely.strtree import STRtree

from fetch_campus import Proj

NAMES = {
    '128': 'Old Physics Building',
    '133': 'Glyn Davis Building (Melbourne School of Design)',
    '134': 'Elisabeth Murdoch Building',
    '148A': 'Arts West – North Wing',
    '148B': 'Arts West – West Wing',
    '150': 'Old Quadrangle',
    '160': 'Peter Hall Building',
    '192': 'David Caro Building (Physics)',
}


def flat(points):
    return [round(value, 1) for point in points for value in point]


def bake(data, outlines, ways):
    project = Proj(*data['center'])
    south, west, north, east = data['bbox']
    bounds = box(*project(north, west), *project(south, east))
    footprints = defaultdict(list)
    names = {}
    for feature in outlines['features']:
        props = feature['properties']
        number, name = props['building_number'], (props['NAME'] or '').strip()
        if not number or not name or name == 'Land':
            continue
        poly = transform(shape(feature['geometry']), lambda lon, lat: project(lat, lon), interleaved=False)
        poly = make_valid(poly).intersection(bounds)
        if poly.area < 4:
            continue
        name = NAMES.get(number, re.sub(r'\s+(?:Building|Bldg?|Bld)\s+' + re.escape(number) + r'$', '', name, flags=re.I))
        if name == 'Melbourne University':
            name = 'University Square Car Park' if number == '107' else f'Building {number}'
        footprints[number].append(poly)
        names[number] = name

    buildings, official = [], []
    for number, pieces in footprints.items():
        outline = union_all(pieces)
        point = outline.representative_point()
        # Use a point on the exterior for arrival so the player is never placed inside the footprint.
        exterior = max(pieces, key=lambda p: p.area).boundary
        perimeter = exterior.interpolate(exterior.project(point))
        buildings.append({'name': names[number], 'number': number, 'p': flat([point.coords[0]]),
                          'edge': flat([perimeter.coords[0]])})
        official.append(outline)

    tree = STRtree(official)
    campus = union_all([make_valid(Polygon(list(zip(a['rings'][0][::2], a['rings'][0][1::2]))))
                        for a in data['areas'] if a['k'] == 'campus'])
    aliases = {'old quad': 'old quadrangle'}
    normalized = lambda text: re.sub(r'[^a-z0-9]+', ' ', re.sub(r'\s*\((?:building )?\d+\w?\)$', '', text, flags=re.I).lower()).strip()
    seen = {normalized(p['name']) for p in buildings}
    for b in sorted(data['buildings'], key=lambda b: -len(b['rings'][0])):
        name = b.get('name', '')
        if not name or b.get('survey', [0, 0, 0])[2] > 0.25:
            continue
        key = normalized(name)
        if aliases.get(key, key) in seen:
            continue
        rings = [list(zip(r[::2], r[1::2])) for r in b['rings']]
        poly = make_valid(Polygon(rings[0], rings[1:]))
        point = poly.representative_point()
        if not bounds.covers(point) or not campus.covers(point):
            continue
        if poly.area and any(poly.intersection(official[i]).area > poly.area * 0.5
                             for i in tree.query(poly, predicate='intersects')):
            continue
        perimeter = poly.boundary.interpolate(poly.boundary.project(point))
        buildings.append({'name': name, 'p': flat([point.coords[0]]), 'edge': flat([perimeter.coords[0]])})
        seen.add(key)

    street_ways = defaultdict(list)
    for way in ways['elements']:
        coords = [project(pt['lat'], pt['lon']) for pt in way.get('geometry', [])]
        if len(coords) > 1:
            line = LineString(coords).intersection(bounds)
            if line.geom_type == 'LineString' and line.length > 1:
                street_ways[way['tags']['name']].append(line)
            elif line.geom_type == 'MultiLineString':
                street_ways[way['tags']['name']].extend(line.geoms)
    streets = []
    for name, sections in street_ways.items():
        merged = linemerge(MultiLineString(sections))
        lines = [merged] if merged.geom_type == 'LineString' else list(merged.geoms)
        streets.append({'name': name, 'lines': [flat(line.simplify(0.25).coords) for line in lines if line.length > 2]})
    return {'buildings': sorted(buildings, key=lambda b: b['name'].lower()),
            'streets': sorted((s for s in streets if s['lines']), key=lambda s: s['name'].lower())}


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('map', type=Path)
    parser.add_argument('outlines', type=Path, help='UniMelb Parkville GeoJSON with building_number and NAME')
    parser.add_argument('ways', type=Path, help='Overpass JSON from named highway ways with geometry')
    parser.add_argument('output', type=Path)
    args = parser.parse_args()
    result = bake(*(json.loads(path.read_text()) for path in (args.map, args.outlines, args.ways)))
    args.output.write_text(json.dumps(result, ensure_ascii=False, separators=(',', ':')) + '\n')
    print(len(result['buildings']), 'buildings and', len(result['streets']), 'streets or paths')
