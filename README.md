# Unimelb Simulator: Parkville on Foot

A walkable 3D preview of the University of Melbourne’s Parkville campus, centred on Old Quadrangle and South Lawn. Explore on foot or by bike in golden-hour light, with mapped street details including benches, bike racks, kerbs, crossings, and tram tracks. Building footprints, roof heights and stepped building sections are adapted from the City of Melbourne’s [2023 Building Footprints](https://data.melbourne.vic.gov.au/explore/dataset/2023-building-footprints/) under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). OpenStreetMap supplies building names, fallback footprints, paths and street fixtures. Ground elevations come from Open-Meteo’s Copernicus DEM. Façades and some roof shapes are modelled approximations.

**[Play the published version](https://xiguahope1.github.io/unimelb-simulator/)**

## Preview

Run `python3 tools/serve.py 5390`, then open [the local preview](http://127.0.0.1:5390/). Three.js and the baked campus map are served locally.

For a phone on the same Wi-Fi, run `python3 tools/serve.py 5391 --lan` and open `http://<computer-local-ip>:5391/` on the phone.

## Controls

- Desktop uses WASD or arrows to move, mouse to look, Shift to sprint, Space to jump, B to mount or dismount, T to change the time of day, and Esc to release the mouse. Click the view to capture the mouse again.
- Touch uses the joystick to move, drag on the view to look, and on-screen buttons to sprint, jump, or mount the bike.
- The Go to menu jumps to Old Quadrangle, South Lawn, Baillieu Library, Arts West, the Melbourne School of Design, Wilson Hall, University Oval, Ormond and Trinity colleges, Melbourne Connect and more.
- The time menu follows Melbourne's real clock by default (sun position, lit windows and street lamps after dark), or jumps to sunrise, midday, golden hour, dusk or night.

The destination menu lists campus buildings by name and building number, along with mapped streets and paths. Nearby names appear on the minimap. Simulated trams run automatically on Swanston Street and Elgin Street. The Lincoln Square destination faces the tracks.

The building directory adapts University of Melbourne [Parkville building outlines](https://services6.arcgis.com/wNUCgbZ3TmLukLnT/ArcGIS/rest/services/UOM_BUILDING_OUTLINES/FeatureServer/10). Street and path names are from [OpenStreetMap](https://www.openstreetmap.org/copyright). The façades of Peter Hall, Old Physics and David Caro use visual references from the University and StudentVIP.

## Publish with GitHub Pages

1. Keep `index.html`, `src/`, `vendor/`, and `data/` at the root of the `main` branch.
2. In the repository, open **Settings → Pages** and select **Deploy from a branch**.
3. Select **main** and **/(root)**, then click **Save**. [GitHub Pages publishing guide](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site)

Future pushes to `main` update the published site. GitHub Pages serves the static files directly, so the Python preview server is only needed for local development. [GitHub Pages deployment overview](https://docs.github.com/en/get-started/start-your-journey/deploying-your-website-automatically)

## Rebuild the map

```sh
python3 tools/fetch_campus.py --name parkville --center=-37.7983,144.9610 --radius 900 --grid 40
python3 -m pip install 'shapely>=2.1,<3'
python3 tools/apply_building_survey.py data/parkville.json
```

The browser reads `data/parkville.json` directly. Add `?data=sample` to use the synthetic starter map. Use `window.toolkit` for camera placement, screenshots, and frame timing during development.

See [the design brief](DESIGN.md) for the preview’s scope and art direction.
