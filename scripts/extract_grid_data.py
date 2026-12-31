import csv
import json
import os
from collections import defaultdict
from pathlib import Path
import zstandard

DATA_DIR = Path(os.environ.get(
    "STL_DATA_DIR",
    os.path.expanduser("~/Downloads/stl-hackathon-2026-grid-starter-main")
))
OUT_PATH = Path("public/data/scope_data.json")


def read_jsonl_zst(path):
    with zstandard.open(path, "rt", encoding="utf-8") as f:
        for line in f:
            yield json.loads(line)


def pick_cast_pose(rec):
    q = rec.get("quality", "missing_both")
    if q == "missing_both":
        return None
    if q == "gap_exceeded":
        fb = rec.get("frame_before")
        fa = rec.get("frame_after")
        candidates = [f for f in (fb, fa) if f and f.get("position") and f.get("view")]
        if not candidates:
            return None
        best = min(candidates, key=lambda x: abs(x.get("offset_ms", 999999)))
        return best["position"], best["view"]
    interp = rec.get("interpolated")
    if interp and interp.get("position") and interp.get("view"):
        return interp["position"], interp["view"]
    return None


def detect_rate_hz(rec):
    fb = rec.get("frame_before")
    fa = rec.get("frame_after")
    if fb and fa and fb.get("offset_ms") is not None and fa.get("offset_ms") is not None:
        gap = fa["offset_ms"] - fb["offset_ms"]
        return 1 if gap >= 700 else 5
    return 5


def main():
    # 1. Index Cloud9 / Cloud9 GC series
    with open(DATA_DIR / "val/series.csv", encoding="utf-8") as f:
        c9_series = [r for r in csv.DictReader(f) if "Cloud9" in r["teams"]]
    series_map = {r["series_id"]: r for r in c9_series}

    # 2. Index valid games for those series
    valid_games = {}
    with open(DATA_DIR / "meta/games.csv", encoding="utf-8") as f:
        for g in csv.DictReader(f):
            if (
                g["title"] == "val"
                and g["series_id"] in series_map
                and g["session_valid"].lower() == "true"
            ):
                valid_games[g["game_id"]] = {
                    "game_id": g["game_id"],
                    "series_id": g["series_id"],
                    "event": series_map[g["series_id"]]["event"],
                    "date": series_map[g["series_id"]]["scheduled_start"][:10],
                    "map": g["map"],
                    "patch": g["patch"],
                    "team1_id": g["team1_id"],
                    "team1_name": g["team1_name"],
                    "team1_score": int(g["team1_score"] or 0),
                    "team2_id": g["team2_id"],
                    "team2_name": g["team2_name"],
                    "team2_score": int(g["team2_score"] or 0),
                    "winner_team_id": g["winner_team_id"],
                }

    # 3. Index rosters (player -> agent & team per game)
    rosters = defaultdict(dict)
    with open(DATA_DIR / "meta/rosters.csv", encoding="utf-8") as f:
        for r in csv.DictReader(f):
            if r["title"] == "val" and r["game_id"] in valid_games:
                rosters[r["game_id"]][r["player_id"]] = {
                    "player_name": r["player_name"],
                    "team_id": r["team_id"],
                    "team_name": r["team_name"],
                    "agent": r["character_name"],
                }

    map_bounds = {}
    ability_casts = []
    operator_rounds = []
    round_totals = defaultdict(int)  # (team_name, map, side) -> total rounds

    print(f"Processing {len(c9_series)} Cloud9 / C9 GC series...")

    for idx, s in enumerate(c9_series, 1):
        sid = s["series_id"]
        feed_path = DATA_DIR / s["file"]
        supp_rel = s.get("ability_supplement", "")
        supp_path = DATA_DIR / supp_rel if supp_rel else None

        if not feed_path.exists():
            continue

        # Load supplement lookup for this series
        supp_lookup = {}
        if supp_path and supp_path.exists():
            for rec in read_jsonl_zst(supp_path):
                if rec.get("in_grid") and rec.get("grid_event_id"):
                    supp_lookup[rec["grid_event_id"]] = rec

        current_game_id = None
        current_round = 0
        player_side = {}  # (game_id, player_id) -> "attacker" | "defender"
        pending_op_rounds = {}  # (game_id, round_num) -> list of op records

        for env in read_jsonl_zst(feed_path):
            for e in env["events"]:
                etype = e["type"]

                # Track full-state snapshots at freeze-time end
                if etype == "round-ended-freezetime" and e.get("includesFullState"):
                    games = e.get("seriesState", {}).get("games", [])
                    if not games:
                        continue
                    g = games[-1]
                    gid = g.get("id")
                    if gid not in valid_games:
                        current_game_id = None
                        continue

                    current_game_id = gid
                    m = g.get("map", {})
                    if m.get("name") and m.get("bounds"):
                        map_bounds[m["name"]] = m["bounds"]

                    segs = g.get("segments", [])
                    current_round = len(segs) if segs else (current_round + 1)

                    for t in g.get("teams", []):
                        t_side = t.get("side", "unknown")
                        t_name = t.get("name", "Unknown")
                        round_totals[(t_name, valid_games[gid]["map"], t_side)] += 1

                        for p in t.get("players", []):
                            pid = p.get("id")
                            player_side[(gid, pid)] = t_side
                            inv = p.get("inventory", {}).get("items", [])
                            has_op = any(
                                "operator" in str(item.get("name", "")).lower()
                                or str(item.get("id", "")).lower() == "operator"
                                for item in inv
                            )
                            if has_op:
                                pos = p.get("position") or {}
                                rinfo = rosters[gid].get(pid, {})
                                rec = {
                                    "series_id": sid,
                                    "game_id": gid,
                                    "map": valid_games[gid]["map"],
                                    "patch": valid_games[gid]["patch"],
                                    "round": current_round,
                                    "team": t_name,
                                    "player": p.get("name") or rinfo.get("player_name", "Unknown"),
                                    "agent": (p.get("character") or {}).get("name") or rinfo.get("agent", "unknown"),
                                    "side": t_side,
                                    "loadout_value": p.get("loadoutValue", 0),
                                    "money_left": p.get("money", 0),
                                    "x": round(pos.get("x", 0), 1) if "x" in pos else None,
                                    "y": round(pos.get("y", 0), 1) if "y" in pos else None,
                                    "round_won": None,
                                }
                                pending_op_rounds.setdefault((gid, current_round), []).append(rec)

                elif etype == "team-won-round" and current_game_id in valid_games:
                    winner_name = (e.get("actor", {}).get("state") or {}).get("name")
                    recs = pending_op_rounds.pop((current_game_id, current_round), [])
                    for rec in recs:
                        rec["round_won"] = (rec["team"] == winner_name)
                        operator_rounds.append(rec)

                elif etype == "player-used-ability":
                    eid = e.get("id")
                    sup = supp_lookup.get(eid)
                    if not sup:
                        continue
                    gid = sup.get("game_id")
                    if gid not in valid_games:
                        continue
                    pose = pick_cast_pose(sup)
                    if not pose:
                        continue
                    pos, view = pose
                    pid = sup.get("player_id")
                    rinfo = rosters[gid].get(pid, {})
                    ability_casts.append({
                        "series_id": sid,
                        "game_id": gid,
                        "map": valid_games[gid]["map"],
                        "patch": valid_games[gid]["patch"],
                        "round": current_round,
                        "team": rinfo.get("team_name", "Unknown"),
                        "player": rinfo.get("player_name", "Unknown"),
                        "agent": rinfo.get("agent", "unknown"),
                        "side": player_side.get((gid, pid), "unknown"),
                        "ability": sup.get("ability") or "unknown",
                        "slot": sup.get("slot") or "UNKNOWN",
                        "x": round(pos["x"], 1),
                        "y": round(pos["y"], 1),
                        "vx": round(view["x"], 3),
                        "vy": round(view["y"], 3),
                        "quality": sup.get("quality", "ok"),
                        "rate_hz": detect_rate_hz(sup),
                    })

        # Flush any pending op rounds whose team-won-round wasn't caught
        for recs in pending_op_rounds.values():
            operator_rounds.extend(recs)

        if idx % 7 == 0 or idx == len(c9_series):
            print(f"  [{idx}/{len(c9_series)}] casts so far: {len(ability_casts)} | op rounds: {len(operator_rounds)}")

    round_summary = [
        {"team": k[0], "map": k[1], "side": k[2], "rounds": v}
        for k, v in round_totals.items()
    ]

    output = {
        "meta": {
            "series_count": len(c9_series),
            "games_count": len(valid_games),
            "casts_count": len(ability_casts),
            "operator_rounds_count": len(operator_rounds),
            "maps": sorted(list(map_bounds.keys())),
            "teams": sorted(list({g["team1_name"] for g in valid_games.values()} | {g["team2_name"] for g in valid_games.values()})),
            "patches": sorted(list({g["patch"] for g in valid_games.values()})),
        },
        "map_bounds": map_bounds,
        "games": list(valid_games.values()),
        "round_totals": round_summary,
        "operator_rounds": operator_rounds,
        "ability_casts": ability_casts,
    }

    OUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    with open(OUT_PATH, "w", encoding="utf-8") as f:
        json.dump(output, f)

    size_mb = OUT_PATH.stat().st_size / (1024 * 1024)
    print(f"\nDone! Wrote {OUT_PATH} ({size_mb:.2f} MB)")
    print("Summary:", json.dumps(output["meta"], indent=2))


if __name__ == "__main__":
    main()
