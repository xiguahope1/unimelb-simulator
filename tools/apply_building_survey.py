#!/usr/bin/env python3
"""Apply the City of Melbourne's 2023 Building Footprints to a fresh campus map."""
import argparse
from collections import defaultdict
import json
from pathlib import Path
from urllib.parse import urlencode
from urllib.request import urlopen

from shapely import make_valid, set_precision, transform
from shapely.geometry import LineString, Polygon, box, shape
from shapely.geometry.polygon import orient
from shapely.ops import unary_union
from shapely.strtree import STRtree

from fetch_campus import Proj

SOURCE = 'https://data.melbourne.vic.gov.au/explore/dataset/2023-building-footprints/'
EXPORT = ('https://data.melbourne.vic.gov.au/api/explore/v2.1/catalog/datasets/'
          '2023-building-footprints/exports/json')
CREDIT = 'City of Melbourne · 2023 Building Footprints (CC BY 4.0, adapted)'
ROOFS = {'Gable': 'gabled', 'Hip': 'hipped', 'Pyramid': 'pyramidal'}
# Detached roof fragment west of Argyle Square. No surveyed building supports it below.
DETACHED_ROOF_OBJECTS = {'21078'}


def download(bounds):
    south, west, north, east = bounds
    corners = [(west, south), (east, south), (east, north), (west, north), (west, south)]
    ring = ','.join(f'{lon} {lat}' for lon, lat in corners)
    query = urlencode({'where': f"intersects(geo_shape, geom'POLYGON (({ring}))')"})
    with urlopen(f'{EXPORT}?{query}', timeout=90) as response:
        return json.load(response)


def polygons(geometry):
    if geometry.geom_type == 'Polygon' and not geometry.is_empty:
        yield geometry
    elif hasattr(geometry, 'geoms'):
        for part in geometry.geoms:
            yield from polygons(part)


def encode(poly):
    poly = orient(poly, sign=1)
    return [[round(value, 2) for pair in list(ring.coords)[:-1] for value in pair]
            for ring in (poly.exterior, *poly.interiors)]


def apply_survey(data, survey):
    if CREDIT in data['credits']:
        raise ValueError('Start from an unmodified OpenStreetMap campus bake.')
    projection = Proj(*data['center'])
    south, west, north, east = data['bbox']
    bounds = box(*projection(north, west), *projection(south, east))
    original = data['buildings']
    originals = []
    for building in original:
        rings = [list(zip(ring[::2], ring[1::2])) for ring in building['rings']]
        originals.append(make_valid(Polygon(rings[0], rings[1:])))
    osm_tree = STRtree(originals)
    structures = defaultdict(list)
    for row in survey:
        if str(row['objectid']) in DETACHED_ROOF_OBJECTS or row['footprint_type'] not in {'Structure', 'Toilet'}:
            continue
        low, high = row['footprint_min_elevation'], row['footprint_max_elevation']
        if low is None or high is None or high - low < 0.25:
            continue
        projected = transform(shape(row['geo_shape']['geometry']), lambda lon, lat: projection(lat, lon),
                              interleaved=False)
        geometric_parts = set_precision(make_valid(projected), 0.01)
        for part, poly in enumerate(polygons(geometric_parts)):
            if poly.area >= 2 and bounds.intersects(poly):
                structures[row['structure_id']].append((row, part, poly))

    if not structures:
        raise ValueError('No valid surveyed buildings intersect the campus map.')

    records, grounded, matches = [], [], {}
    for structure, parts in structures.items():
        ground = min(row['footprint_min_elevation'] for row, _, _ in parts)
        ground_parts = [poly for row, _, poly in parts if row['footprint_min_elevation'] <= ground + 0.25]
        anchor = unary_union(ground_parts).representative_point()
        for row, part, poly in parts:
            offset = round(row['footprint_min_elevation'] - ground, 2)
            height = round(row['footprint_max_elevation'] - row['footprint_min_elevation'], 2)
            candidates = [(poly.intersection(originals[i]).area, int(i))
                          for i in osm_tree.query(poly, predicate='intersects')]
            overlap, index = max(candidates, default=(0, -1))
            fields = {}
            if overlap >= poly.area * 0.35:
                fields = {key: original[index][key]
                          for key in ('name', 'material', 'kind') if key in original[index]}
            record = dict(fields, id=f'city-{row["objectid"]}-{part}', rings=encode(poly),
                          h=height, survey=[round(anchor.x, 2), round(anchor.y, 2), offset],
                          structure=structure)
            if len(parts) == 1 and row['roof_type'] in ROOFS:
                record['roof'] = ROOFS[row['roof_type']]
            if offset <= 0.25:
                grounded.append(poly)
                # Keep the existing ID on the main wall section so bespoke façades still attach.
                if overlap > 5 and overlap >= min(poly.area, originals[index].area) * 0.55:
                    if index not in matches or overlap > matches[index][0]:
                        matches[index] = overlap, record
            records.append(record)

    for index, (_, record) in matches.items():
        record['id'] = original[index]['id']

    survey_tree = STRtree(grounded)
    fallback = []
    for index, poly in enumerate(originals):
        if index in matches:
            continue
        pieces = [grounded[i] for i in survey_tree.query(poly, predicate='intersects')]
        overlap = poly.intersection(unary_union(pieces)).area if pieces else 0
        if overlap <= poly.area * 0.2:
            fallback.append(original[index])

    data['buildings'] = records + fallback
    data['credits'].append(CREDIT)
    data['buildingSurvey'] = {'source': SOURCE, 'structures': len(structures), 'volumes': len(records),
                              'osmFallbacks': len(fallback)}
    build_exterior_shells(data)
    return data


def build_exterior_shells(data):
    """Draw overlapping survey sections as a single exterior, keeping the original collision shapes."""
    from shapely import union_all

    def footprint(record):
        rings = [list(zip(r[::2], r[1::2])) for r in record['rings']]
        return set_precision(make_valid(Polygon(rings[0], rings[1:])), 0.01)

    # Gate 10 passes under the John Medley Building's upper floors.
    for record in data['buildings']:
        if record['id'] != 'city-26130-0' or record['survey'][2] >= 5.3:
            continue
        x, z, low = record['survey']
        passage = LineString([(-31.1, 127), (-26.2, 92.4)]).buffer(2.6)
        piers = list(polygons(footprint(record).difference(passage)))
        ceiling = 5.3
        for index, pier in enumerate(piers):
            data['buildings'].append(dict(record, id=f"{record['id']}-gate-pier-{index}",
                                          rings=encode(pier), h=round(ceiling - low, 2),
                                          survey=[x, z, low]))
        record['h'] = round(record['h'] + low - ceiling, 2)
        record['survey'][2] = ceiling
        break

    groups = defaultdict(list)
    for record in data['buildings']:
        if 'survey' in record:
            groups[record['structure']].append((record, footprint(record)))
    # Survey groups can contain multiple structures on different ground levels.
    # Keep connected cantilevers, but extend shallow disconnected bases to the terrain.
    repairs = 0
    for group in groups.values():
        for record, poly in sorted(group, key=lambda pair: pair[0]['survey'][2]):
            low = record['survey'][2]
            if not 0.6 <= low <= 5 or poly.area < 60 or '-gate-pier-' in record['id']:
                continue
            supports = [(other['survey'][2] + other['h'], outline)
                        for other, outline in group if other is not record and other['survey'][2] < low]
            if any(top >= low - 0.1 and poly.distance(outline) <= 0.10 for top, outline in supports):
                continue
            align = [top for top, outline in supports if top < low and low - top <= 2
                     and poly.intersection(outline).area >= poly.area * 0.45]
            if align:
                floor = max(align)
            elif low <= 2 or not any(poly.distance(outline) < 1 for _, outline in supports):
                floor = 0
            else:
                continue
            record['h'] = round(record['h'] + low - floor, 2)
            record['survey'][2] = floor
            repairs += 1

    surveyed = [poly for group in groups.values() for _, poly in group]
    tree = STRtree(surveyed)
    for record in data['buildings']:
        if 'survey' not in record:
            poly = footprint(record)
            intersections = [poly.intersection(surveyed[i]) for i in tree.query(poly, predicate='intersects')]
            if poly.area and union_all(intersections).area >= poly.area * 0.7:
                record['coveredBySurvey'] = True

    shells = []
    for structure, group in groups.items():
        sections = [(record['survey'][2], round(record['survey'][2] + record['h'], 2), poly, record)
                    for record, poly in group]
        heights = sorted({level for low, high, _, _ in sections for level in (low, high)})
        bands = []
        for low, high in zip(heights, heights[1:]):
            active = [(poly, record) for a, b, poly, record in sections if a <= low < b]
            if len(active) > 1:
                bands.append((low, high, union_all([poly for poly, _ in active], grid_size=0.01), active))
            else:
                bands.append((low, high, active[0][0] if active else Polygon(), active))
        if len(group) == 1 or not any(low > 0 for low, _, _, _ in sections) and all(len(active) <= 1 for _, _, _, active in bands):
            continue
        for index, (low, high, solid, active) in enumerate(bands):
            above = bands[index + 1][2] if index + 1 < len(bands) else Polygon()
            below = bands[index - 1][2] if index else Polygon()
            for part, poly in enumerate(polygons(solid)):
                _, donor = max(active, key=lambda pair: (poly.intersection(pair[0]).area,
                                                          bool(pair[1].get('name'))))
                roof = poly.difference(above, grid_size=0.01)
                if poly.area < 0.02:
                    continue
                soffit = poly.difference(below, grid_size=0.01) if low > 0.25 else Polygon()
                fields = {key: donor[key] for key in ('name', 'material', 'kind') if key in donor}
                shells.append(dict(fields, id=f'shell-{structure}-{index}-{part}', structure=structure,
                                   h=round(high - low, 2), survey=[*donor['survey'][:2], low],
                                   rings=encode(poly), caps=[encode(p) for p in polygons(roof) if p.area >= 0.02],
                                   soffits=[encode(p) for p in polygons(soffit) if p.area >= 0.02]))
    data['buildingSurvey']['baseRepairs'] = data['buildingSurvey'].get('baseRepairs', 0) + repairs
    data['buildingShells'] = shells


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('map', type=Path, help='Campus JSON produced by fetch_campus.py')
    parser.add_argument('--survey', type=Path, help='Previously downloaded City of Melbourne JSON export')
    args = parser.parse_args()
    data = json.loads(args.map.read_text())
    survey = json.loads(args.survey.read_text()) if args.survey else download(data['bbox'])
    apply_survey(data, survey)
    output = args.map.with_suffix('.tmp')
    output.write_text(json.dumps(data, separators=(',', ':'), ensure_ascii=False) + '\n')
    output.replace(args.map)
    print(data['buildingSurvey'])


if __name__ == '__main__':
    main()
