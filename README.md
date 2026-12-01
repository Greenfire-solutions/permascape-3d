# Permascape 3D

A permaculture site designer. Type any address and the land loads in 3D with its real
slope, a satellite photo, rainfall, frost dates, hardiness zone, wind and soil. Then design on
it: swales on contour, keyline patterns, ponds, sectors, zones, guilds, hedgerows, paddocks,
fences, plants that grow over the years, buildings, and water running over the ground. Permie,
the built-in AI designer, can draw a whole first design or answer questions about your land.

## The app at a glance

- **Brief**: the client intake (who, budget, years, water, animals, what to keep, access needs,
  goals in their words). Paste an email, call transcript or visit notes and Permie fills it in,
  never overwriting what you typed, and lists what is still worth asking. Your own designer
  details (name, business, contact) are kept once and printed on every plan and report.
- **Design** (the 3D land). Tool rail on the left, grouped the way a designer works:
  Select, Water, Shape, Plan, Plants, Build. Each group opens a labelled flyout with a
  keyboard key for the common tools (V, M, C, K, W, Z, S, F, P, G, H, B). Space also
  goes back to Select from any other tool.
  Copy and paste anything you select (Ctrl or ⌘ C, X, V): the copy lands where you point
  on the ground, and a pasted pond or swale digs itself in. Ctrl or ⌘ D duplicates in place.
- **Inspector** on the right with tabs: Inspect (the selection, tool options, a step-by-step
  card that carries the live review score and its top warnings, and the design summary),
  Analyze (overlays including the soil map, sectors, wind rose), Site (land, climate, soil,
  existing conditions), Tasks (the season watch, this month's jobs grouped by plant kind, the
  journal), Layers (your own pictures under the design, and "show the design as built by
  year 1, 2 or 3").
- **Plants**: the 209-plant core library, each judged against your climate, with search, layer and
  function filters, the planting calendar for your land, and one-press Plant, Guild or Hedgerow.
  **Plant packs** add more and are switched on per project (Plant library, "Plant packs"):
  European trees, European hedgerow and wild shrubs, and common garden ornamentals, so trees
  and hedges already on the land can be drawn as they are. A new project starts with the packs
  of its region switched on. Only switched-on plants are offered in the pickers, the zone guide,
  guild and hedgerow suggestions and to Permie; a plant already on the design keeps working
  when its pack is switched off. Packs live in `src/lib/packs/`.
- **Calendar**: the next twelve months of jobs from every plant and bed (formative pruning,
  tree guards, spillway walks), and a harvest calendar.
- **Water**: month-by-month water budget. Reference evaporation by the FAO-56 Hargreaves method
  from your temperatures, plant demand from canopy and water need, roof catchment into tanks,
  tank shortfall and the tank size that carries the driest run. Household water (people times
  gallons a day) and animal water (from the paddocks and coops) count too, and with a well,
  mains or spring the shortfall is shown as drawn from that supply.
- **Budget**: what the design costs to install, line by line and by build year, from 17
  editable unit prices (ballpark US to start), with labour and contingency, against the client's
  budget. Move any line to another year. Spreadsheet export. **Find nurseries** asks Permie to
  search for local suppliers of the plant list.
- **Review**: a live score (0 to 100) over six areas (water, plants and diversity, zones and
  flow, climate and sectors, soil and earthworks, siting and safety). Every weak spot has a
  one-press next step, and problems point at the exact elements ("Show me"). Nothing gets
  credit for being absent.
- **Ask Permie**: the AI designer (below).
- Timeline dock: any date and hour (real sun and shadows) and a growth slider to 30 years.

Grew out of `docs-original-permascape_3d.tsx` (the single-file prototype from Downloads),
with the plant record, journal, monthly tasks, growth timeline and analysis overlays taken
from the Canopy OS spec.

## Start it

Read `READ ME FIRST.txt`. In short: right-click **Start Permascape** > Open the first time
(macOS asks once), then double-click it. The download (made by `scripts/package.sh`, one zip
per Mac) carries Node v22.23.4 (with npm) in `runtime/`, the one server package (`pngjs`) in
`node_modules/` and the built app in `dist/`, so nothing is fetched, installed or built on the
buyer's Mac. A plain source checkout still works: `scripts/setup.sh` fetches the pinned Node
(checked against the nodejs.org checksum, nothing system-wide) and the launcher installs
`pngjs`. It starts the server on http://127.0.0.1:8140 and opens it. Projects are saved in
`~/Permascape 3D Data` (a folder that already has `data/projects` keeps using it; or set
`PERMASCAPE_DATA`). Logs: `~/Library/Logs/Permascape3D/`. `CLAUDE.md` is the guide for
making it your own.

`scripts/package.sh` works from a bare `git archive` (no node_modules, no dist): it builds the
app from the lockfile in a scratch folder and writes `dist/Permascape 3D (Intel Mac).zip` and
`(Apple Silicon).zip`.

`dist/BUILD-SOURCE.txt` is a fingerprint of the source the build came from
(`scripts/source-hash.mjs`). If the source changes, the launcher rebuilds (getting the build
tools first if needed, which takes minutes on an older Mac), and `npm test` fails until
`npm run build` is run, so a commit can never ship a stale build.

By hand: `npm install && npm run build && npm start`. For development, `npm start` in one
terminal and `npm run dev` (Vite on 8141, proxies `/api` to 8140) in another.

## Where the land comes from (all free, no keys)

| what | source | notes |
|---|---|---|
| address to place | US Census geocoder for street addresses, then OpenStreetMap Nominatim | coordinates and Google Maps links also work; a satellite preview lets you click the site square onto the property |
| elevation | USGS 3DEP lidar (1 m), else AWS Terrain Tiles | US gets lidar; everywhere else 3 to 30 m |
| satellite photo | Esri World Imagery | tiles cached in `data/cache` |
| climate | Open-Meteo ERA5, 2015 to 2024 | rainfall, frost dates, USDA zone (an estimate: 10 km cells) |
| soil | USDA Soil Data Access (SSURGO) | US only |
| hardiness zone | USDA 2023 map by ZIP (phzmapi.org) | US; estimated from climate elsewhere |
| wild plants nearby | GBIF occurrence records | worldwide |
| wind | Open-Meteo ERA5, daily dominant direction 2020 to 2024 | wind rose and sectors |
| flood zones | FEMA National Flood Hazard Layer | US; mapped 1% a year flood areas and floodways |
| wetlands | US Fish and Wildlife Service National Wetlands Inventory | US |
| streams | USGS National Hydrography Dataset (OpenStreetMap waterways when it is down) | US |
| soil across the site | USDA SSURGO map unit polygons, clipped to the site | drainage, flooding, runoff group, pH for each unit |
| roads, buildings, water | OpenStreetMap via Overpass | mapped buildings can be added as existing |
| 10-day forecast and alerts | Open-Meteo forecast, National Weather Service alerts | the season watch; kept three hours |

Everything fetched is cached under `data/cache`, so a site opens offline the second time.
Projects are JSON files in `data/projects`.

## What it does

- **Tools:** select and drag, measure (distance, rise, grade), raise and lower (by strength, or to a fixed height or
  depth measured from the ground at the brush centre), smooth, flatten
  (shift-click copies a height), swale on contour (follows the exact level line), freehand
  swale (spoil berm always goes downhill), berm, pond (digs a bowl that fills to its rim),
  zones 0 to 5, paths, 45 plant species, garden beds, buildings, greenhouse, tank, compost,
  coop, beehive, irrigation emitters, water drop and rainfall simulation.
- **Analysis overlays:** slope classes, aspect, elevation, water flow (flow accumulation),
  sun hours for the timeline's date with shade from hills, trees and buildings. Contours.
- **Timeline:** real sun position for any date and time (live shadows), and a growth slider
  up to 30 years ahead. Deciduous trees go bare in winter, colour in fall, blossom and fruit.
- **Plant record:** species, zone fit, planted date, source, cost, notes, and a journal.
  **Tasks** for the month come from each plant's prune and harvest months; ticking one logs it.
- **Existing or proposed, and build years:** every element is existing (kept, not priced) or
  proposed in year 1, 2 or 3. Permie gives each change a year; the Budget, the report and the
  "show by year" filter use them.
- **Report and proposal:** a branded client document: a cover letter (write it, or Permie drafts
  it from the brief and the design), a scaled plan drawing (north arrow, scale bar, legend,
  title block), the 3D view, the brief, the land, what the public maps show (flood, wetlands,
  streams, soil units), climate with both frost seasons, water, the budget by year, the review,
  the planting plan grouped by kind and year, the planting calendar, structures and features.
  Prints, saves as PDF, or saves as one self-contained web page to email the client.
- **Files:** autosave, undo and redo, save as copy, export PNG, the plan drawing (11 x 8.5 in at
  300 dpi), GLB 3D model, CSV, GeoJSON (QGIS, ArcGIS), KML (Google Earth) and DXF (AutoCAD,
  Vectorworks, SketchUp) in real coordinates, JSON project file, and import. Import a property
  line from a county KML or GeoJSON.

## Permaculture tools added in the second build

- **Tree guild** (G): click once to plant a fruit or nut tree with nitrogen fixers, nutrient
  miners, insect plants, pest confusers and living mulch around its drip line, every one chosen
  to fit your hardiness zone.
- **Hedgerow** (H): drag a line; a tall windbreak row at the tree's own spacing plus a staggered
  shrub row, auto-picked for your zone (or choose).
- **Keyline pattern** (K): click the keypoint; the keyline follows the exact contour and parallel
  lines are laid either side at your spacing, previewed as you hover.
- **Sectors** (S): drag wedges for wind, cold wind, fire, views, noise, wildlife, flood and cold
  air. "Map sun and wind sectors" draws the real solstice sun arcs (sunrise and sunset bearings
  and noon height) and the prevailing summer and winter wind from five years of measured data,
  with a wind rose by season.
- **Fence** (F) with post count, **Paddock** with animals, head count, the area they need and
  rest days for rotation.
- **Straight lines or freehand**: fences (straight by default), paths, hedgerows, berms and
  freehand swales can be drawn corner by corner. Corners snap onto the corners and sides of
  fences, paths, zones, paddocks and the property line, so a new fence starts exactly where the
  last one ends or tees into its side. Click the first corner again to close a fence or path
  into a loop. Shift locks the angle to 15° steps, Alt places a corner without snapping,
  Backspace takes the last corner back. Esc or picking another tool keeps the corners placed
  so far as a finished line.
- **Edit corners**: select a fence, path, zone, paddock or the property line to drag its
  corners, pull a new corner out of the amber dot on any side, and double-click (or Alt-click) a
  corner to remove it. Each edit is one undo step.
- **Lock in place**: the lock button beside Duplicate in the inspector pins a plant, structure,
  fence, path, zone or the property line where it is. Clicking it still selects it, but dragging
  moves the view instead of the element, its corners show no handles, and the Delete key leaves
  it alone (the Delete button still works). Copies come out unlocked.
- **Your own pictures under the design** (Layers tab, or when building a new site): lay a drone
  photo, a scanned plan or a hand sketch over the land, in place of or on top of the satellite
  photo. The pictures are a stack (the satellite photo is one of them): reorder, hide, fade,
  lock or remove each one. Zones, paths and contours always stay above the pictures, in the 3D
  view, the plan drawing and the report. **Align** draws the picture over everything: drag
  inside it to move it, the white corners to resize it (or, with **Pull corners**, to move each
  corner on its own and straighten a photo taken at an angle), the amber dot to turn it (Shift
  for 15° steps), or type the turn and width. **Match points** opens your picture side by side
  with the map: the map side shows one other picture at a time (the satellite photo, another of
  your pictures, or the bare land with the design), switched from a list. Both sides zoom and
  pan. Click a spot on one side and the same spot on the other, in either order; each pair
  gets a number and colour, and any point can be dragged to fine-tune it. Two pairs line it up
  keeping its shape; with "Allow perspective", three pairs may also skew it and four or more
  straighten a photo taken at an angle. "Show the fit" lays the result on the map side, with
  how well the points agree; the matched points are kept, so matching can be picked up again. Pictures are reduced to
  4096 pixels across and stored beside the project in `projects/<id>.images/`; they travel
  inside an exported project file and with Save as a copy. Every change is one undo step. A
  picture is drawn into the same 2048 pixel ground texture as everything else (about 10 cm
  per pixel on a 200 m site), and the part outside the site square is not shown.

## The professional layer (third build)

- **Property line** tool (Plan group): trace it or import it; outside is dimmed, the area is
  measured, and anything outside it is flagged.
- **Siting checks** a senior designer runs: swales on slopes over 15 to 20%, earthworks across a
  road or drive, buildings, tanks, ponds and hives within 50 ft of a stream, compost, coops and
  paddocks within 100 ft, livestock in the stream, anything in a FEMA flood area or a mapped
  wetland (with the permit it would need), buildings on drainage lines or poorly drained soil,
  willow and poplar near buildings.
- **Plant checks**: disease hosts (red cedar beside apples, pears, quince or serviceberry for
  cedar-apple rust; white pine with currants and gooseberries), black walnut's juglone, and
  plants that spread or are listed invasive in parts of the US. Hedgerows and guilds never pick
  them automatically, and pick plants that suit the climate, humidity and soil, not only the zone.
- **Pond catchment**: select a pond to see how much land drains to it, the runoff a year, how
  many times that fills it, and a spillway width rule of thumb.
- **Season watch** in Tasks: the 10-day forecast as jobs, naming the tender plants before a
  frost, the swales and spillways before heavy rain, the young trees before a dry hot week.
- The sun and wind sectors radiate from the house and move with it.
- Imperial mode is imperial everywhere: plant spacing in inches, beds in feet, heat in °F,
  contours at 1, 2, 5 and 10 ft. The steepest slope reported is the steepest 1% of the land,
  not one spike cell on a road cut.
- Works on a tablet; on a phone the panel opens over the map from the header button.

## Permie, the AI designer

Runs on Claude Code on this Mac (`claude -p`, your own Claude sign-in; no API key is read and
`ANTHROPIC_API_KEY` is removed from the child). It is told the land in numbers: site size, a
10 by 10 terrain grid of height, slope, aspect and drainage lines, climate, frost, chill, soil,
measured wind, everything already placed, and the plant ids that grow here.

- **Design my land**: pick goals (food forest, market garden, water first...) and extra wishes.
  It returns 12 to 40 proposed changes (swales, ponds, tanks, zones, guilds, hedges, paddocks,
  paths) with a reason for each. They preview on the land as outlines; tick what you want and
  press Add. One Undo takes the whole proposal back.
- **Ask anything**: questions about your land (it may search the web for nurseries or local
  rules), with optional proposed changes.
- Agents propose, you decide: nothing is added until you press Add. Answers are scrubbed of em
  dashes. Each call runs in an empty temp folder with no MCP servers, skills or settings, and
  its transcript folder is deleted afterwards. The conversation is saved with the project.
- "Deeper design" uses Opus instead of Sonnet (slower). A design takes 30 to 120 seconds.
- **It checks its own work.** After every design a second pass, the critic, re-reads the
  proposal against the land, the brief and the hard rules (disease hosts, invasive plants,
  windbreak side, swale slope, flood, wetlands, stream buffers, the client's numbers, the
  budget), drops the mistakes and adds corrections, and says what it changed. The instant rule
  checks also run on every proposal before it is added.
- While a proposal previews, Permie shrinks to a small card so the land can be seen.
- It knows the brief, the public map layers, the cost estimate and price list, and what is
  existing, and gives every change a build year. Head counts and shed sizes follow the brief.
- Three more jobs: **Brief** (reads client notes into the intake form), **Proposal** (drafts
  the cover letter), **Find nurseries** (searches the web for suppliers of the plant list).

## Zone plant guide

Draw a zone (0 to 5) and the guide opens on its own. It judges every switched-on plant
(`src/lib/library.ts` and the packs in `src/lib/packs/`) against this site and this zone, and gives dates for this exact place:

- **Climate model** (`server/geo.mjs`, `src/lib/advisor.ts`): frost dates with a safe date
  (9 years in 10), winter chill hours, summer heat and growing degree days, wet seasons and the
  Koppen climate type, from 10 years of Open-Meteo ERA5. US sites use the official USDA 2023
  hardiness zone for their ZIP. You can set your own zone and frost dates (Site panel), and
  every date follows.
- **Annual crops are simulated** day by day: frost, soil warmth at planting, heat that bolts
  greens or stops fruit set, warm nights (tomatoes, potatoes), day length for onions, hot wet
  tropical summers, and thermal time so cool weather slows growth. Works in either hemisphere.
- **Perennials** are checked for hardiness zone, chill hours, summer heat, ripening heat,
  season length, humidity, soil pH, wet ground and measured sun hours in the zone.
- **Microclimate**: the zone's slope and aspect (a sun-facing slope is half a zone warmer, a
  frost pocket half a zone colder), real sun hours with shade, drainage lines and soil.
- **Varieties** chosen for the place (low-chill apples in Texas, hardneck garlic in Colorado,
  short-day onions in Florida).
- **Actions**: Add a bed (with its sow, plant-out and harvest jobs in Tasks), Place one, or
  Fill zone at the plant's own spacing, dated for the next planting window.
- **Zone 5** (and 4): plants recorded growing wild within 20 km, from GBIF.

`test/advisor.test.mjs` checks the advisor against published extension calendars for Austin,
Boulder, Phoenix, Miami, Seattle, Sydney, London, Nairobi and Fairbanks (frozen climate
snapshots in `test/fixtures`, so it runs offline).

## Tests

- `npm test` (56 checks): guilds, hedgerows, keyline, sun sectors against published solstice
  bearings, the water budget with household, animals and a well, the design review (no credit
  for empty things), applying an AI proposal with the client's numbers, the wind rose, plant
  conflicts and invasives, siting rules, the cost estimate, clipping the public map layers,
  GeoJSON, KML and DXF exports and property line import, units in US terms, the season watch;
  terrain maths, earthworks, flow, sun, sun hours, plants, TIFF and climate parsing, the plant
  advisor in nine real places, and the server (its own instance on 8142 with throwaway data).
- `npm run build && node test/e2e.mjs [--shots dir]`: real headless Chrome drives the whole
  thing on a real address (needs internet): every tool, every workspace, review fixes, and
  Permie's propose, preview, apply and undo path (with a canned AI answer, `PERMASCAPE_FAKE_AI=1`,
  so the test costs nothing). `E2E_ADDRESS="..."` to try another place.

## Ports

8140 app, 8141 Vite dev, 8142 tests. `/api/whoami` answers `app: permascape-3d`; the server
exits with code 3 if its port is taken, and the launcher never takes over a stranger's port.
