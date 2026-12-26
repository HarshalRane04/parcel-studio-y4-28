# Parcel Studio

[Open the project story](https://y4-bangkok-parcel-studio.oculus-rex-6266.chatgpt.site/project) · [Launch the studio](https://y4-bangkok-parcel-studio.oculus-rex-6266.chatgpt.site/) · [Read the two-page brief](public/project/brief.pdf)

[![A dimensioned three-storey housing proposal on the illustrative Soi 13 plot](public/project/cover.png)](https://y4-bangkok-parcel-studio.oculus-rex-6266.chatgpt.site/project)

I built Parcel Studio to help a landowner decide which idea to take to an architect. On Sangkhom Songkhro Soi 13 in Bangkok, four concepts reach the requested 200 m². All four overlap mapped roofs. Keeping the buildings changes the question to whether a new building and its entrance can fit together.

The tool studies residential zone Y.4-28, Wang Thonglang. It compares four standard forms and two site-specific alternatives, with a separate dwelling study at Lat Phrao 71. Plot outlines, rights of access and measured building conditions still require evidence. These are early design studies.

## A working day with Parcel Studio

| Decision | Try it | Take away |
|---|---|---|
| Architect reviewing a client change | [Add 2 m² of entry paving](https://y4-bangkok-parcel-studio.oculus-rex-6266.chatgpt.site/?plot=B&design=step&panel=compare#study=1&paving=2). Compare the stepped block and garden block. Inspect individual studio sizes, shared space, flights and openings in **Floors**. | A comparison sheet, floor plans, a cutaway, and a layered DXF in metres. |
| Developer screening two sites | [Keep the mapped buildings on two 365 m² plots](https://y4-bangkok-parcel-studio.oculus-rex-6266.chatgpt.site/?plot=A&design=local-court&view=plan&panel=compare&against=B). Thep Sena accommodates the tested 200 m² garden court. The Soi 13 search found no fit with the pedestrian approach. | A shortlist with the road assumptions, named follow-ups and missing evidence. A search that found no fit leaves other layouts open for investigation. |
| Project team preparing a site visit | [Check the assumed side gate at Lat Phrao 71](https://y4-bangkok-parcel-studio.oculus-rex-6266.chatgpt.site/?plot=CORNER-71&panel=units&homes=1&gate=side&storeys=2&review=field). Ask about delivery clearance, staging, ground levels, utilities and busy entrances near the site. | A printable visit sheet, a portable field notebook and an action list. The modeled pedestrian route alone cannot establish vehicle access. |

### Keep decisions and observations separate

1. Use **Save option** before changing the design. Pick a stage and note the decision. Open **Project review** to find the study, compare it with another option or reopen its settings. Reopening calculates with current evidence. A saved observation stays dated.
2. In **Compare**, the two views use one metric scale. The change column is available when the boundary, use and type of study match. Verify the evidence behind any mapped overlap. An archived intersection area can be available when the underlying municipal polygon is offline.
3. Under **Follow-up**, use a saved option to record an owner, due date and document reference. **Action list** brings the active studies together in due-date order. Marking a task reviewed leaves the rule checks unchanged. Export a CSV to take to a meeting.
4. For a site visit, open **Field notebook** on the saved option. Download the visit JSON. On a second device, use **Project review → Saved studies → Open visit file**. Enter observations, download the completed file, and open it again on the original device. Review each proposed change. The original value is kept when edits conflict unless you select the incoming value.

5. For a design handoff, choose **Project review → Saved studies → Download project**. Select the options to take with you. Open the resulting `.project.json` on another device with **Open project file**. The preview identifies existing options. An exact match is skipped. A changed version can be added as a separate copy. Reopening runs the current checks. Municipal boundaries still require a fresh lookup.

Project files contain private study details including editable coordinates, internal notes, assignments and recorded observations. Keep them within the team. Use a visit file to collect field notes without sharing the full design. A file can include up to 64 options and 4 MB of data. Each comparison and check in a received file is a dated observation supplied by its author.

Records live in this browser on this device. The example sites look up a map window around the plot in Bangkok’s building inventory. Drawn and imported custom plots use the local map until you choose **Site context → Check city buildings**. If the city service is unavailable, choose **Retry city lookup** after reconnecting. Private browsing and storage limits may make them temporary. No invitations or emails are sent. A visit file includes the option label, road and gate assumptions, mapped reference names, assignees and site notes. Share it only with the project team. It omits geometry, private decision notes, rule calculations and the other saved options. Use a project file to resume the saved options, a CSV for a meeting register and GeoJSON for exchanging a single boundary.

### Drawing handoff

- **Floors** shows concept rooms, circulation and stairs where the tested plan fits. Unsupported footprints retain the measured shell and state what is missing. Confirm structure, light, ventilation, egress, services and accessibility with the design team.
- **Export** offers HTML drawing sets for printing. Use A4 at **100%** with browser headers off. Measure the 50 mm calibration bar before scaling a print. At 200 m², the illustrated Soi 13 floor plans use 1:100 for the garden and stepped blocks, 1:125 for the side court and 1:150 for the pavilion. The corner sets use 1:400 site drawings and 1:50 floor plans. Read the scale on each sheet when the design changes.
- Open the DXF in model space using metres. Coordinates are eastings and northings in WGS 84 / UTM zone 47N (EPSG:32647). Only the selected floor is initially visible. Thaw the other `A-Lnn-*` layers to inspect the remaining levels. A grid coordinate does not establish survey precision.
- The office and visit workflows draw on [AIA guidance about schematic design](https://www.aia.org/resource-center/defining-the-architects-basic-services) and the site due diligence questions in [RICS guidance, Appendix A](https://www.rics.org/content/dam/ricsglobal/documents/to-be-sorted/valuation-of-development-property---first-edition.pdf). The Bangkok rule sources are listed separately under [data and survey evidence](DATA.md). This project makes no cost or valuation estimates.

### Reviewing a revised boundary

[Move the Soi 13 outline one metre east](https://y4-bangkok-parcel-studio.oculus-rex-6266.chatgpt.site/?plot=B&view=plan&panel=boundary&example=shift) to see why comparing area alone can miss a problem. Both outlines measure 365 m². The simulated revision takes in 19 m² of new ground and leaves out 19 m² from the previous plot. Test the selected road edge and check the building conflicts again.

1. Save the current option. For a template choose **Export → Boundary points · CSV**. Beside **Edit plot**, open **More plot actions → Import DXF or coordinates**.
2. Use a drawing or table in WGS 84 / UTM zone 47N (EPSG:32647), in metres. Confirm the datum with the source. This reader covers up to 500 vertices and files up to 2 MB within 7.5 km east or west and north or south of the study origin. The rule set still covers only Y.4-28.
3. Preview the net area and exclusions. The dashed line marks the current outline. Green shows ground gained and orange hatching shows ground lost. Pick the frontage on the plan or by edge number. A matching edge may be preselected. For a register entry with no outline, choose **Attach to** only if the source matches its land number and sheet. The association remains unverified. Enter the width for any changed street and check any second road or water edge.
4. **Revise this site** keeps the located buildings fixed in map coordinates and takes all boundary exclusions from the new file. Overlap makes this choice available. Check that both drawings refer to the same land. **Start a new site** takes the use, requested area, unit count and programme assumptions into a separate study. It clears previous road, bank, paving and retained inputs. Re-enter anything relevant.
5. Confirm the source, apply the boundary and save a second option. The imported site stays custom. Check road status, retained floor area and current survey evidence independently. Use **Undo edit** to revert the change. The city building query stays off until requested for the custom site.

| Input | Supported geometry |
|---|---|
| Spreadsheet | Paste two columns of easting and northing or open comma- or tab-separated rows. Optional headers include `Easting,Northing` and `Point,Easting,Northing`. Use a decimal point. Row order defines the boundary, and the studio closes the ring. |
| Boundary CSV with exclusions | Use `Ring,Point,Easting,Northing` with the outer ring marked `C-SITE`. Put each exclusion in a separate contiguous group, starting with `C-HOLE-1` and continuing in order. Point IDs are labels. |
| DXF | Use one isolated closed, straight, zero-width LWPOLYLINE in model space on the world XY plane at Z = 0. In a larger drawing, put the plot on `C-SITE` and title exclusions on `C-HOLE`. Other layers, including roof and road lines, stay out of the parcel. Retained-building voids export separately on `C-KEPT-VOID`. |
| Other exchange formats | Choose **Import GeoJSON** for a WGS 84 polygon with longitude first, or **Open project file** for complete saved options. |

CAD checks follow the Autodesk references for [polyline groups and bulges](https://help.autodesk.com/view/ACD/2025/ENU/?guid=GUID-748FC305-F3F2-4F74-825A-61F04D757A50), [drawing spaces](https://help.autodesk.com/cloudhelp/2024/ENU/AutoCAD-DXF/files/GUID-3610039E-27D1-4E23-B6D3-7E60B22BB5BD.htm) and [insertion units](https://help.autodesk.com/cloudhelp/2025/ENU/AutoCAD-Core/files/GUID-A58A87BB-482B-4042-A00A-EEF55A2B4FD8.htm). The studio requires an ASCII DXF with `$INSUNITS = 6` and absolute metre coordinates. Request a converted file when the source is a local grid, DWG, unitless drawing, curved parcel or another datum.

## Three cases to inspect

| Study plot | What to inspect |
|---|---|
| Sangkhom Songkhro Soi 13 | Start here to see how a 200 m² brief changes with road width, building type and open-ground assumptions. The drawn lot is illustrative. The generic forms test a redevelopment scenario. The occupied-site alternatives expose the difficulty of placing a building and an entrance around mapped roofs. |
| Soi Thep Sena | Select this plot and compare **Residential garden court** with **Shallow residential bar**. On the illustrative lot each reaches 200 m² in the baseline, at 6.1 m and 6.5 m high respectively. Both clear the two checked roof inventories. Open each checklist to see what still needs a road survey or detailed design. |
| Lat Phrao 71 | Open **Corner unit plans** to compare one or two homes with the mapped buildings kept. Select the same storey count and switch between the main road and the assumed side gate. Inspect usable area per unit, then follow the stair from the plan into the section and 3D view. |

## Open on a Mac

Open `dist/index.html` in a current desktop browser. In the portable download, unzip the folder and open `index.html`. The application includes its geometry engine, model, font and map data. The two illustrated plots and the corner example work offline. Open `project.html` for the guided examples. When available, the browser fetches the official full-zone polygon from the Bangkok Metropolitan Administration. The offline interior and the complete online boundary are identified separately in the rule checks.

## Try the Soi 13 comparison

1. Select any concept. Orbit the model, open **Plan** for north-up geometry, or open **Section** for the true-scale cut through the frontage. **Envelope** shows the selected scheme’s spatial constraints. Click **Rule checks** for its floor schedule, measurements, thresholds and sources.
2. The default 365 m² plot has a 16 m frontage. With a 200 m² housing target and the assumed 5.40 m road width, the low block has two 100 m² floors and stands 6.40 m tall. The stepped block has 80, 80 and 40 m² floors and stands 9.60 m tall. They leave 265 and 285 m² of open ground, respectively. The side-court L block delivers two 100 m² floors and reserves 173.79 m² of planting. The single-storey pavilion delivers 200 m² on one level and leaves 165 m² open. Expand **Compare measurements** to see the target gap for every design.
3. Under **More assumptions**, convert 2 m² of planting to paving. The low block retains 137 m² of planting against 132.5 m² required. The stepped block retains 142 m² against 142.5 m² required, so its planting check fails. The floor schedules stay at 200 m². Set paving back to zero to restore the example.
4. Change the building type to business-service office or choose another road-facing edge. Compare all schedules and checks again. The same floor-area request can give different outlines and rule thresholds even when several designs meet the target. On the same Soi 13 site, the office pavilion reaches 184.32 m² and shows a 15.68 m² shortfall.
5. Use **Edit plot** to move corners or type local east/north coordinates in metres. The adjacent menu supports drawing a new plot, drawing a title exclusion, importing GeoJSON and undoing or redoing changes. Draw cuts inside the parcel and finish each one. The **Site context** panel updates its distances for a changed plot. **Export** offers a resumable WGS 84 parcel, full calculated results, a comparison CSV and a printable architect brief.

6. Open **More assumptions** to model a second street and select its edge and width. Open **Located retained buildings** to preserve an intersecting footprint or import a measured building. Enter a known height and floor area, or leave them unresolved. **Legal review & source documents** groups the remaining survey, authority and drawing work for the selected scheme. The comparison report and JSON include this review. **Net programme area** accepts user-supplied net-to-gross percentages.
7. Select a rule with a spatial effect and choose **Show on model**. Use the zoning extent layer to see which coverage is available. The section compares the same cross-plot transect. Its label identifies a cut that misses a building.

## Source and use checks

- The mapped vehicular centreline screen tests exterior-side alignment near three positions on the selected edge. It allows up to 30° of angular difference and a search distance of 10–25 m depending on the entered width. A second candidate within 1.5 m makes the match ambiguous. An offset that differs from half the entered width by more than 2 m flags the numerical street checks for review. These are mapping heuristics. They do not establish public dedication, an absence of intervening title strips or the applicable road datum.
- On Soi 13 the selected illustrative plot edge lies about 6.2–6.4 m from the mapped road centreline, versus 2.7 m for half the modeled street width. This discrepancy is a specific reason to request a title and road survey. On a loss of connectivity, the app retains its dated, checked offline interior. When the municipal record responds with changed expected zoning evidence, the relevant zoning checks move to review.
- Thai National MR55 §19 requires each collective-housing unit to contain at least 20 m² of internal residential area. The requested new units cannot fit if their combined minimum exceeds the new gross area. At or above the aggregate floor threshold, individual internal layouts and their common space still require review. [National regulation, page 4](https://download.asa.or.th/03media/04law/cba/mr/mr43-55-upd68.pdf#page=4)
- Land area is shown in m² and Thai title units. One rai is 1,600 m², one ngan 400 m² and one square wa 4 m². The 365 m² example is 91.25 square wa. [Thai Ministry of Commerce, annex](https://www.dit.go.th/media/x3ic3key/ba5908b5-f8bb-4cdb-bca2-ab86db47930f.pdf)

## Geometry and scope

- Calculations and rendering use WGS 84 / UTM 47N grid metres. Buildings and roads use the same scale as the parcel. The planar section uses equal horizontal and vertical units. The ground surface and road datum are assumed level.
- Each floor is clipped to the applicable envelope. A concave parcel can split into multiple buildable components. The single-building generator chooses a connected floor plate and preserves interior voids. Setback curves have a conservative polygonal approximation with less than 15 mm excess at a 3 m radius.
- The four generic massing families use 3.2 m floor-to-floor heights. Context-specific massing uses its own recorded storey heights, and the measured corner dwelling plans use 3 m per storey. The office profile targets at most 240 m² and the housing profile at most 2,000 m², including declared retained floor area in each size budget. These are bounded concept studies. The generator does not establish the maximum development yield.
- The interactive parcel supports a simple polygon with disjoint interior exclusions, up to 500 total vertices. The GeoJSON file chooser accepts WGS 84 Polygon geometry or individual Polygon features in a collection. Split separate land parcels before import. Invalid intersections and title exclusions produce a reason. GeoJSON imports use longitude first. Export normalizes polygon winding and preserves the physical frontage and bank.
- Road widths, classifications, water-bank coincidence and the location of retained buildings need site evidence. The second-street flag refers corner and multi-road conditions for review. Unsupported occupancy, mixed uses, parking layouts, fire design, easements, survey grade and permit decisions require separate assessment. A failed design target and an unresolved legal check are displayed separately.
- The Soi 13 outline is illustrative. The city register gives the street a 5.40–5.65 m width range. It does not fix either legal road edge at the plot. The site is shown with clearance assumed for redevelopment. Neighbouring heights come from estimates where supported and are shown flat where unknown. See [data and survey evidence](DATA.md) for dates, distances, sources and licences.

## Run or change the source

Use Node 22.12 or newer and npm. From this directory run

```sh
npm ci
npm run dev
```

Vite prints the local address. To produce the portable build and run the solver regression tests, use

```sh
npm run build
npm test
```

Free optional developer checks include a separately implemented geometric reference using GEOS and PROJ and a browser acceptance run with Chrome installed on macOS. The geometry reference includes generated parcel cases and measures the emitted floor outlines. The browser test starts with external HTTP services blocked.

```sh
uv run tests/geometry_oracle.py
node tests/browser-check.mjs http://127.0.0.1:5173/
```

Pass the address printed by Vite if a different port is used. To verify the downloadable build, pass the full file URL of the built HTML to the same browser test.

The project story and its drawings are regenerated from the model by `npm run project` as part of the build. With librsvg installed, `npm run cover` refreshes the social image. With uv and librsvg, `npm run booklet` also refreshes the linked two-page PDF. Verify the linked examples after any changes.

Additional checks can run against a built preview. Adjust the address to match the preview server.

```sh
uv run tests/context_oracle.py
uv run tests/corner_oracle.py
uv run tests/check_cad.py
node tests/studio-browser.mjs http://127.0.0.1:4173/
node tests/review-browser.mjs http://127.0.0.1:4173/
node tests/story-browser.mjs http://127.0.0.1:4173/
node tests/boundary-browser.mjs http://127.0.0.1:4173/
node tests/source-browser.mjs http://127.0.0.1:4173/
node tests/nearby-browser.mjs http://127.0.0.1:4173/
node tests/visit-browser.mjs http://127.0.0.1:4173/
node tests/project-browser.mjs http://127.0.0.1:4173/
# Requires Chrome and the Playwright WebKit runtime
node tests/quantity-browser.mjs http://127.0.0.1:4173/
drawings=$(mktemp -d)
Y4_QA_OUTPUT="$drawings" node tests/print-browser.mjs http://127.0.0.1:4173/
uv run tests/check_drawing_scale.py "$drawings"
```

The geometry tests compare output coordinates against independent GEOS calculations. The drawing tests re-import the emitted DXFs, open separately generated CAD examples, and measure the rendered PDFs. They check consistency with the inputs, which can include illustrative or unverified data.

The pure solver and rule ledger are in `src/engine.js`. The metric model, software fallback and section are in `src/scene.js`. The source and evidence panel is in `src/inspect.js`. The data recipe and original study inputs are under `scripts/`. Runtime source links and the local map licence accompany every build.

## Parcel records and the corner study

The picker contains 27 records. Twelve have usable source geometry when the municipal service is available. Ten of those load from the offline package. The other fifteen Treasury land numbers have no released individual outline in the cited source. Select one to read its evidence or attach a measured boundary. Source geometry and use rights are reviewed separately at the two public-property sites and seven mapped land-use sites.

Choose **Open Lat Phrao 71 corner study** to start with the two branches of a mapped junction and a modeled decision to keep one roof. Its six-sided 1,083 m² parcel is hypothetical. Select **Lat Phrao 65/1 · กท3125** to request a real municipal land outline with two physical road frontages. Its 4,686.53 m² mapped area differs from its 4,808 m² register entry, and the secondary legal road line and public-purpose permissions are unresolved. The 24.78 m municipal building-height record applies to an existing mapped building. Select the building to see its source, then test a keep scenario using the retained-building controls.

The app compares the geometry of two independently selected roads. It has additional checks for the local corner-visibility cut and retained buildings. A measured GFA and surveyed height can be entered per building. The PDF links in **Legal review & source documents** open at the governing pages. The **parcel evidence register** lists the geographic evidence and differences in area, and the **site context** panel identifies municipal building observations and satellite estimates separately.

To regenerate the human-readable parcel source register and redistributable mapped-use outlines after changing the library, run `node scripts/parcel-dossier.mjs` before building. Run `npm test` for the unit suite and `uv run tests/corner_oracle.py` for the additional GEOS corner and retention checks.

## Site-specific designs

For every located study the studio also generates a court and a bar using the same requested use and gross area as the four generic designs. The court and bar can vary in storey count, height, width-to-depth ratio and grid orientation. Select **View neighborhood evidence** to inspect named restaurants, offices, shopping, schools and other recorded uses near the plot. The same panel shows how many neighboring heights are known, their quartiles and their sources. **Fit selected design** frames its actual floor plates on large sites.

The context search measures distances to the plot geometry. Its 300 m place radius and 150 m exterior-building radius are architectural study choices. Dated observations and estimates are labeled. The legal solver checks both street planes and the jurisdiction-specific limits independently. Switching occupancy updates the customized and generic options together. A site with an unlocated title stays unavailable until geometry is supplied.

The plot-by-plot catalogue covers the twelve study locations, including the two municipal boundaries checked against their archive signatures. From the source root run `node scripts/design-catalogue.mjs public/data/design-catalogue.html` to regenerate the packaged edition. This additional step needs the source services or a local research cache. The catalogue uses a common 200 m² collective-housing brief and four proposed units. A plot URL can contain `?plot=CORNER-71&design=local-court`. Browse the catalogue from the source panel or open its HTML file with the portable release.


## Placement and neighborhood-map checks

Custom floor plates use complete rectangular or orthogonal court geometry. The occupied-site scenario keeps mapped building outlines and tests an unobstructed 1.5 m-wide pedestrian access sketch connected to the finite primary frontage. Two sources can describe the same building with different outlines. A positive mapped conflict, uncertainty or missing approach is reported for the design. Choose **Test assumed removal** to examine a hypothetical clearance of other buildings while protecting explicitly retained structures. Permission, title, exact access and site levels need separate evidence. The four generic families are comparison massings and report their own conflicts.

For the seven previously held designs, open the retained-building study on the design card to see the tested footprints, floor counts and entrances. On a matching baseline plot the selector can replay reviewed alternatives in the plan, 3D view and rule checklist. An alternate gate or a proposal occupying a school activity area carries a separate condition. Changing the boundary, street, building type or programme runs the normal design search for those inputs. [Read the seven-case study](public/retained-cases.html).

In **View neighborhood evidence**, search by name or use, select a category or browse the complete set of mapped records within 300 m. The default highlights and the printed comparison keep a shorter set of up to twelve records. Each located row has **Show on map**. The plan shows the selected reference and its measured relationship to the plot. A venue uses its recorded point. A mapped park uses its polygon, and a located city height observation uses its recorded footprint or a previously checked nearest-point pair. **Back to references** reopens the same row. A point or straight-line distance does not locate the entrance or establish a walking route.

## Corner dwelling floor plans

Open **Corner unit plans** on the studio’s study navigation. Choose the dwelling count, entrance and floor to compare the measured plan, usable area and stair. **See in 3D** frames the current scheme. The Plan and Section controls use the same metre geometry. The retained-building study links back to this workspace in the hosted and portable editions. An example link is `?plot=CORNER-71&panel=units&homes=1&gate=side&floor=1`.

`scripts/prepare_corner_units.py` generates the room layouts from `src/corner-unit-sites.json`. Room and stair polygons, openings, walls and shared landings form the area ledger. Single-household and collective-housing studies use different stair assumptions. The site study retains the two roof inventories and the explicit building. A changed street or parcel, conflicting current roof, or inadequate open-ground allowance requires a new siting check. Road rights, façade openings and separation from the retained buildings remain subject to survey and authority review.
