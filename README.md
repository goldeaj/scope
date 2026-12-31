# SCOPE — VALORANT Tactical Scouting & Coach Intelligence

Built for the **Sky's The Limit 2026: Cloud9 × JetBrains Hackathon**, **SCOPE** turns official [GRID](https://grid.gg) VALORANT match event feeds and 3D ability spatial supplements into an evidence-backed scouting workspace for coaches and analysts.

## Core Modules

1. **Overview Dashboard** — Live KPIs, top abilities chart, recent valid-game log, and an always-visible Evidence Pill (maps, casts, Op rounds) synced to global filters (Team, Map, Side, Patch).
2. **Utility Intelligence** — Interactive 2D tactical canvas aligned to official VALORANT minimap transforms (with GRID map bounds fallback), explicitly separating **Observed** layers (Heatmap [OBS], Cast + Aim Vectors [OBS]) from **Inferred** projections (Projected Rays [INF]), with 3×3 spatial sector concentration and a 5 Hz Only precision filter.
3. **Operator Profiler** — Tracks freeze-time-end Operator equips, presence rate, Attack vs. Defense volume and win rate, primary AWPer share, economy thresholds, and barrier-drop starting positions colored by Win/Loss or Side.
4. **Match Prep & Insights Engine** — Auto-generated, evidence-backed tactical callouts, Cloud9 self-scout benchmark comparison, and one-click Markdown scouting brief export.

## Data Methodology & License Compliance

- **Observed vs. Inferred:** Cast dots and aim ticks use exact GRID `val-ability-supplements` 3D positions and unit `view` vectors (`in_grid: true`). Projected landing rays are isolated on an optional dashed amber `[INF]` layer.
- **Data Hygiene:** Valid sessions only (`session_valid == true`), `gap_exceeded` / `missing_both` quality handling, and explicit 5 Hz (200 ms) vs. 1 Hz (VCT Americas 2025) sampling fidelity tracking.
- **No GRID Data Committed:** No `.zst`, `.jsonl`, `meta/` CSVs, or `public/data/` files are tracked in git.

## Local Setup (For Judges)

1. Stream and pre-aggregate telemetry from a local clone of `stl-hackathon-2026-grid-starter` outside this repo:
   - `python3 -m venv .venv && source .venv/bin/activate && pip install zstandard`
   - `STL_DATA_DIR=/path/to/stl-hackathon-2026-grid-starter python scripts/extract_grid_data.py`
2. Run the app:
   - `npm install && npm run dev`

## Built With JetBrains & Legal Notice

- **JetBrains Tooling:** Developed in **JetBrains WebStorm** (TypeScript, React, Vite, and integrated Python extraction workflow).
- **Third-Party Assets:** Optional minimap transforms and ability/agent icons are fetched client-side at runtime from the community-maintained `valorant-api.com` endpoint with an automatic geometric GRID-bounds fallback; no Riot or GRID assets are committed to this repository.
- **Riot Games Disclaimer:** SCOPE isn't endorsed by Riot Games and doesn't reflect the views or opinions of Riot Games or anyone officially involved in producing or managing Riot Games properties. Riot Games, and all associated properties are trademarks or registered trademarks of Riot Games, Inc.
