import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Crosshair,
  Flame,
  Printer,
  Shield,
  Swords,
  Zap,
} from 'lucide-react';
import type {
  AbilityCast,
  MapBounds,
  OperatorRound,
  RoundTotal,
  ScopeGame,
} from '../types/scope';
import {
  fetchValorantMaps,
  loadMapImage,
  makeProjector,
  type ValorantMapCallout,
  type ValorantMapMeta,
} from '../utils/valorantMaps';
import {
  fetchValorantAgents,
  getAbilityIcon,
  getAgentIcon,
  type ValorantAgentAssets,
} from '../utils/valorantAssets';

interface MatchPrepProps {
  allGames: ScopeGame[];
  allCasts: AbilityCast[];
  allOps: OperatorRound[];
  roundTotals: RoundTotal[];
  mapBounds: Record<string, MapBounds>;
  selectedTeam: string;
  selectedMap: string;
  selectedSide: string;
  selectedPatch: string;
}

interface ZoneSummary {
  zone: string;
  countA: number;
  countB: number;
  opsBCount: number;
  cx: number;
  cy: number;
  sx: number;
  sy: number;
  topAbilityA: string;
  topAbilityB: string;
  topAgentB: string;
  collisionScore: number;
}

interface HoveredZone {
  data: ZoneSummary;
  xPct: number;
  yPct: number;
}

const CANVAS_SIZE = 560;
const MIN_ZOOM = 1;
const MAX_ZOOM = 8;

function formatLabel(slug: string): string {
  return slug
    .split('-')
    .map((w) => (w ? w[0].toUpperCase() + w.slice(1) : ''))
    .join(' ');
}

function formatCalloutName(c: ValorantMapCallout): string {
  const sup = c.superRegionName.trim();
  const reg = c.regionName.trim();
  if (!sup || sup === 'Attacker Side' || sup === 'Defender Side') {
    return sup ? `${sup.replace(' Side', '')} ${reg}` : reg;
  }
  if (reg.toLowerCase().startsWith(sup.toLowerCase())) return reg;
  return `${sup} ${reg}`;
}

function getNearestCallout(
  x: number,
  y: number,
  callouts: ValorantMapCallout[]
): string {
  if (callouts.length === 0) return 'Map Zone';
  let best = callouts[0];
  let bestDist = Infinity;
  for (const c of callouts) {
    const d = (c.location.x - x) ** 2 + (c.location.y - y) ** 2;
    if (d < bestDist) {
      bestDist = d;
      best = c;
    }
  }
  return formatCalloutName(best);
}

export default function MatchPrep({
  allGames,
  allCasts,
  allOps,
  mapBounds,
  selectedTeam,
  selectedMap,
  selectedPatch,
}: MatchPrepProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const zoneNodesRef = useRef<ZoneSummary[]>([]);

  const [valMaps, setValMaps] = useState<Record<string, ValorantMapMeta>>({});
  const [valAgents, setValAgents] = useState<Record<string, ValorantAgentAssets>>({});
  const [mapImage, setMapImage] = useState<HTMLImageElement | null>(null);
  const [hoveredZone, setHoveredZone] = useState<HoveredZone | null>(null);
  const [zoom, setZoom] = useState<number>(1);
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const dragRef = useRef<{
    active: boolean;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
    moved: boolean;
  }>({ active: false, startX: 0, startY: 0, origX: 0, origY: 0, moved: false });

  const teams = useMemo(
    () => Array.from(new Set(allCasts.map((c) => c.team))).sort(),
    [allCasts]
  );

  const maps = useMemo(() => {
    const counts = new Map<string, number>();
    for (const c of allCasts) {
      if (mapBounds[c.map]) counts.set(c.map, (counts.get(c.map) ?? 0) + 1);
    }
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1])
      .map(([m]) => m);
  }, [allCasts, mapBounds]);

  const [teamA, setTeamA] = useState<string>(() =>
    selectedTeam !== 'ALL' && teams.includes(selectedTeam)
      ? selectedTeam
      : teams[0] ?? ''
  );
  const [teamB, setTeamB] = useState<string>(() => {
    const other = teams.find((t) => t !== (selectedTeam !== 'ALL' ? selectedTeam : teams[0]));
    return other ?? teams[0] ?? '';
  });
  const [prepMap, setPrepMap] = useState<string>(() =>
    selectedMap !== 'ALL' && mapBounds[selectedMap] ? selectedMap : maps[0] ?? ''
  );
  const [scenario, setScenario] = useState<'a_atk_vs_b_def' | 'a_def_vs_b_atk'>(
    'a_atk_vs_b_def'
  );

  useEffect(() => {
    fetchValorantMaps().then(setValMaps);
    fetchValorantAgents().then(setValAgents);
  }, []);

  useEffect(() => {
    if (selectedTeam !== 'ALL' && teams.includes(selectedTeam)) {
      setTeamA(selectedTeam);
      if (teamB === selectedTeam) {
        const alt = teams.find((t) => t !== selectedTeam);
        if (alt) setTeamB(alt);
      }
    }
  }, [selectedTeam, teams, teamB]);

  useEffect(() => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
    setHoveredZone(null);
  }, [prepMap, teamA, teamB, scenario]);

  useEffect(() => {
    if (selectedMap !== 'ALL' && mapBounds[selectedMap]) {
      setPrepMap(selectedMap);
    }
  }, [selectedMap, mapBounds]);

  const activeMapMeta = valMaps[prepMap.toLowerCase()] ?? null;
  const bounds = mapBounds[prepMap];

  useEffect(() => {
    let cancelled = false;
    if (!activeMapMeta) {
      setMapImage(null);
      return;
    }
    loadMapImage(activeMapMeta.displayIcon).then((img) => {
      if (!cancelled) setMapImage(img);
    });
    return () => {
      cancelled = true;
    };
  }, [activeMapMeta]);

  const sideA = scenario === 'a_atk_vs_b_def' ? 'attacker' : 'defender';
  const sideB = scenario === 'a_atk_vs_b_def' ? 'defender' : 'attacker';

  const castsA = useMemo(
    () =>
      allCasts.filter(
        (c) =>
          c.team === teamA &&
          c.map === prepMap &&
          c.side === sideA &&
          (selectedPatch === 'ALL' || c.patch === selectedPatch)
      ),
    [allCasts, teamA, prepMap, sideA, selectedPatch]
  );

  const castsB = useMemo(
    () =>
      allCasts.filter(
        (c) =>
          c.team === teamB &&
          c.map === prepMap &&
          c.side === sideB &&
          (selectedPatch === 'ALL' || c.patch === selectedPatch)
      ),
    [allCasts, teamB, prepMap, sideB, selectedPatch]
  );

  const opsB = useMemo(
    () =>
      allOps.filter(
        (o) =>
          o.team === teamB &&
          o.map === prepMap &&
          o.side === sideB &&
          (selectedPatch === 'ALL' || o.patch === selectedPatch)
      ),
    [allOps, teamB, prepMap, sideB, selectedPatch]
  );

  const allZoneSummaries = useMemo<ZoneSummary[]>(() => {
    const callouts = activeMapMeta?.callouts ?? [];
    const mapA = new Map<
      string,
      { count: number; sumX: number; sumY: number; abilities: Map<string, number> }
    >();
    const mapB = new Map<
      string,
      {
        count: number;
        sumX: number;
        sumY: number;
        abilities: Map<string, number>;
        agents: Map<string, number>;
      }
    >();
    const opsByZone = new Map<string, number>();

    for (const c of castsA) {
      const z = getNearestCallout(c.x, c.y, callouts);
      const cur = mapA.get(z) ?? { count: 0, sumX: 0, sumY: 0, abilities: new Map() };
      cur.count += 1;
      cur.sumX += c.x;
      cur.sumY += c.y;
      cur.abilities.set(c.ability, (cur.abilities.get(c.ability) ?? 0) + 1);
      mapA.set(z, cur);
    }

    for (const c of castsB) {
      const z = getNearestCallout(c.x, c.y, callouts);
      const cur = mapB.get(z) ?? {
        count: 0,
        sumX: 0,
        sumY: 0,
        abilities: new Map(),
        agents: new Map(),
      };
      cur.count += 1;
      cur.sumX += c.x;
      cur.sumY += c.y;
      cur.abilities.set(c.ability, (cur.abilities.get(c.ability) ?? 0) + 1);
      cur.agents.set(c.agent, (cur.agents.get(c.agent) ?? 0) + 1);
      mapB.set(z, cur);
    }

    for (const o of opsB) {
      if (o.x === null || o.y === null) continue;
      const z = getNearestCallout(o.x, o.y, callouts);
      opsByZone.set(z, (opsByZone.get(z) ?? 0) + 1);
    }

    const keys = new Set([...mapA.keys(), ...mapB.keys(), ...opsByZone.keys()]);
    return Array.from(keys)
      .map((zone) => {
        const a = mapA.get(zone);
        const b = mapB.get(zone);
        const countA = a?.count ?? 0;
        const countB = b?.count ?? 0;
        const opsBCount = opsByZone.get(zone) ?? 0;
        const total = countA + countB;

        const cx =
          total > 0
            ? ((a?.sumX ?? 0) + (b?.sumX ?? 0)) / total
            : activeMapMeta?.callouts.find((c) => formatCalloutName(c) === zone)?.location.x ?? 0;
        const cy =
          total > 0
            ? ((a?.sumY ?? 0) + (b?.sumY ?? 0)) / total
            : activeMapMeta?.callouts.find((c) => formatCalloutName(c) === zone)?.location.y ?? 0;

        const topAbilityA =
          a ? Array.from(a.abilities.entries()).sort((x, y) => y[1] - x[1])[0]?.[0] ?? '' : '';
        const topAbilityB =
          b ? Array.from(b.abilities.entries()).sort((x, y) => y[1] - x[1])[0]?.[0] ?? '' : '';
        const topAgentB =
          b ? Array.from(b.agents.entries()).sort((x, y) => y[1] - x[1])[0]?.[0] ?? '' : '';

        const overlap = countA > 0 && countB > 0 ? Math.min(countA, countB) * 2 : 0;
        const collisionScore = overlap + opsBCount * 3 + total * 0.2;

        return {
          zone,
          countA,
          countB,
          opsBCount,
          cx,
          cy,
          sx: 0,
          sy: 0,
          topAbilityA,
          topAbilityB,
          topAgentB,
          collisionScore,
        };
      })
      .sort((x, y) => y.collisionScore - x.collisionScore);
  }, [castsA, castsB, opsB, activeMapMeta]);

  const collisionZones = useMemo(
    () => allZoneSummaries.filter((z) => z.countA > 0 && z.countB > 0).slice(0, 4),
    [allZoneSummaries]
  );

  const oppThreats = useMemo(() => {
    const grouped = new Map<
      string,
      { player: string; agent: string; ability: string; count: number }
    >();
    for (const c of castsB) {
      const key = `${c.player}|${c.agent}|${c.ability}`;
      const cur = grouped.get(key) ?? {
        player: c.player,
        agent: c.agent,
        ability: c.ability,
        count: 0,
      };
      cur.count += 1;
      grouped.set(key, cur);
    }
    return Array.from(grouped.values())
      .sort((a, b) => b.count - a.count)
      .slice(0, 5);
  }, [castsB]);

  const oppOpSummary = useMemo(() => {
    if (opsB.length === 0) return null;
    const byPlayer = new Map<
      string,
      { player: string; agent: string; rounds: number; wins: number; decided: number }
    >();
    for (const o of opsB) {
      const cur = byPlayer.get(o.player) ?? {
        player: o.player,
        agent: o.agent,
        rounds: 0,
        wins: 0,
        decided: 0,
      };
      cur.rounds += 1;
      if (o.round_won !== null) {
        cur.decided += 1;
        if (o.round_won) cur.wins += 1;
      }
      byPlayer.set(o.player, cur);
    }
    const top = Array.from(byPlayer.values()).sort((a, b) => b.rounds - a.rounds)[0];
    return {
      totalRounds: opsB.length,
      topPlayer: top.player,
      topAgent: top.agent,
      winRate: top.decided > 0 ? Math.round((top.wins / top.decided) * 100) : null,
    };
  }, [opsB]);

  const h2hGames = useMemo(
    () =>
      allGames.filter(
        (g) =>
          g.map === prepMap &&
          ((g.team1_name === teamA && g.team2_name === teamB) ||
            (g.team1_name === teamB && g.team2_name === teamA))
      ),
    [allGames, prepMap, teamA, teamB]
  );

  // Render crisp observer-grade zone markers (no blown-out fog)
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !bounds) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const size = CANVAS_SIZE;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = size * dpr;
    canvas.height = size * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    ctx.fillStyle = '#0c1017';
    ctx.fillRect(0, 0, size, size);

    ctx.save();
    ctx.translate(size / 2 + pan.x, size / 2 + pan.y);
    ctx.scale(zoom, zoom);
    ctx.translate(-size / 2, -size / 2);

    const useMinimap = Boolean(activeMapMeta && mapImage);
    const baseProj = makeProjector(size, useMinimap ? activeMapMeta : null, bounds);
    const MAP_MARGIN = 44;
    const innerSize = size - MAP_MARGIN * 2;
    const proj =
      baseProj.mode === 'minimap'
        ? {
            ...baseProj,
            pad: MAP_MARGIN,
            drawSize: innerSize,
            toCanvas: (x: number, y: number) => {
              const raw = baseProj.toCanvas(x, y);
              const scale = innerSize / size;
              return {
                px: MAP_MARGIN + raw.px * scale,
                py: MAP_MARGIN + raw.py * scale,
              };
            },
          }
        : baseProj;

    if (proj.mode === 'minimap' && mapImage) {
      ctx.save();
      ctx.globalAlpha = 0.9;
      ctx.drawImage(mapImage, MAP_MARGIN, MAP_MARGIN, innerSize, innerSize);
      ctx.restore();
    } else if (proj.mode === 'bounds') {
      ctx.strokeStyle = 'rgba(100, 226, 200, 0.25)';
      ctx.strokeRect(proj.ox, size - proj.oy - proj.drawH, proj.drawW, proj.drawH);
    }

    // Subtle individual cast ticks (low-opacity crisp dots, no additive white blowout)
    for (const c of castsA) {
      const { px, py } = proj.toCanvas(c.x, c.y);
      ctx.fillStyle = 'rgba(100, 226, 200, 0.28)';
      ctx.beginPath();
      ctx.arc(px, py, 2.2, 0, Math.PI * 2);
      ctx.fill();
    }
    for (const c of castsB) {
      const { px, py } = proj.toCanvas(c.x, c.y);
      ctx.fillStyle = 'rgba(232, 91, 100, 0.28)';
      ctx.beginPath();
      ctx.arc(px, py, 2.2, 0, Math.PI * 2);
      ctx.fill();
    }

    // Team B Operator starting positions (Amber crosshairs)
    for (const o of opsB) {
      if (o.x === null || o.y === null) continue;
      const { px, py } = proj.toCanvas(o.x, o.y);
      ctx.save();
      ctx.strokeStyle = '#f5b942';
      ctx.fillStyle = 'rgba(245, 185, 66, 0.25)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(px, py, 5.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(px - 8.5, py);
      ctx.lineTo(px + 8.5, py);
      ctx.moveTo(px, py - 8.5);
      ctx.lineTo(px, py + 8.5);
      ctx.stroke();
      ctx.restore();
    }

    // Crisp dual-ring zone markers + hover targets
    const projectedZones: ZoneSummary[] = allZoneSummaries.slice(0, 14).map((z) => {
      const { px, py } = proj.toCanvas(z.cx, z.cy);
      return { ...z, sx: px, sy: py };
    });
    zoneNodesRef.current = projectedZones;

    for (const z of projectedZones) {
      const isClash = z.countA > 0 && z.countB > 0;
      const isHovered = hoveredZone?.data.zone === z.zone;
      const total = z.countA + z.countB;
      const r = Math.min(16, Math.max(9, 8 + Math.sqrt(total) * 0.85));

      ctx.save();
      if (isClash) {
        ctx.strokeStyle = isHovered ? '#ffe082' : 'rgba(245, 185, 66, 0.85)';
        ctx.lineWidth = isHovered ? 2.4 : 1.6;
        ctx.setLineDash([4, 3]);
        ctx.beginPath();
        ctx.arc(z.sx, z.sy, r + 6, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
      }

      // Split ring: Team A (teal) & Team B (coral)
      if (z.countA > 0 && z.countB > 0) {
        const shareA = z.countA / total;
        ctx.beginPath();
        ctx.arc(z.sx, z.sy, r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * shareA);
        ctx.strokeStyle = '#64e2c8';
        ctx.lineWidth = 3.2;
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(z.sx, z.sy, r, -Math.PI / 2 + Math.PI * 2 * shareA, Math.PI * 1.5);
        ctx.strokeStyle = '#e85b64';
        ctx.lineWidth = 3.2;
        ctx.stroke();
      } else {
        ctx.beginPath();
        ctx.arc(z.sx, z.sy, r, 0, Math.PI * 2);
        ctx.strokeStyle = z.countA > 0 ? '#64e2c8' : '#e85b64';
        ctx.lineWidth = 2.4;
        ctx.stroke();
      }

      // Dark center badge with total count
      ctx.fillStyle = isHovered ? '#17202e' : 'rgba(13, 17, 24, 0.92)';
      ctx.beginPath();
      ctx.arc(z.sx, z.sy, r - 2.5, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#f2f6fc';
      ctx.font = '700 10px "JetBrains Mono", monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(total || z.opsBCount), z.sx, z.sy + 0.5);

      // Compact zone label below marker
      ctx.font = '600 9.5px "Space Grotesk", Inter, sans-serif';
      const label = z.zone.toUpperCase();
      const tw = ctx.measureText(label).width;
      ctx.fillStyle = 'rgba(10, 13, 19, 0.82)';
      const labelY = Math.min(size - 18, z.sy + r + 4); ctx.fillRect(z.sx - tw / 2 - 4, labelY, tw + 8, 13);
      ctx.fillStyle = isClash ? '#f5b942' : '#d8e0ec';
      const labelTextY = Math.min(size - 11.5, z.sy + r + 10.5); ctx.fillText(label, z.sx, labelTextY);
      ctx.restore();
    }
    ctx.restore();
  }, [bounds, activeMapMeta, mapImage, castsA, castsB, opsB, allZoneSummaries, hoveredZone, zoom, pan]);

  const clampPan = (x: number, y: number, z: number) => {
    const maxOffset = ((z - 1) * CANVAS_SIZE) * 0.65;
    return {
      x: Math.max(-maxOffset, Math.min(maxOffset, x)),
      y: Math.max(-maxOffset, Math.min(maxOffset, y)),
    };
  };

  const applyZoomAt = (nextZoom: number, clientX?: number, clientY?: number) => {
    const clamped = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, Number(nextZoom.toFixed(2))));
    if (clamped === 1) {
      setZoom(1);
      setPan({ x: 0, y: 0 });
      return;
    }
    const canvas = canvasRef.current;
    if (!canvas || clientX === undefined || clientY === undefined) {
      setZoom(clamped);
      setPan((p) => clampPan(p.x, p.y, clamped));
      return;
    }
    const rect = canvas.getBoundingClientRect();
    const sx = ((clientX - rect.left) / rect.width) * CANVAS_SIZE - CANVAS_SIZE / 2;
    const sy = ((clientY - rect.top) / rect.height) * CANVAS_SIZE - CANVAS_SIZE / 2;
    const ratio = clamped / zoom;
    const nextX = sx - (sx - pan.x) * ratio;
    const nextY = sy - (sy - pan.y) * ratio;
    setZoom(clamped);
    setPan(clampPan(nextX, nextY, clamped));
  };

  const handleWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.25 : 1 / 1.25;
    applyZoomAt(zoom * factor, e.clientX, e.clientY);
  };

  const handleMouseDown = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (zoom <= 1) return;
    dragRef.current = {
      active: true,
      startX: e.clientX,
      startY: e.clientY,
      origX: pan.x,
      origY: pan.y,
      moved: false,
    };
  };

  const handleMouseUp = () => {
    dragRef.current.active = false;
  };

  const handleCanvasMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const sx = ((e.clientX - rect.left) / rect.width) * CANVAS_SIZE;
    const sy = ((e.clientY - rect.top) / rect.height) * CANVAS_SIZE;

    if (dragRef.current.active) {
      const dx = e.clientX - dragRef.current.startX;
      const dy = e.clientY - dragRef.current.startY;
      if (Math.hypot(dx, dy) > 3) dragRef.current.moved = true;
      setPan(clampPan(dragRef.current.origX + dx, dragRef.current.origY + dy, zoom));
      setHoveredZone(null);
      return;
    }

    const wx = (sx - CANVAS_SIZE / 2 - pan.x) / zoom + CANVAS_SIZE / 2;
    const wy = (sy - CANVAS_SIZE / 2 - pan.y) / zoom + CANVAS_SIZE / 2;

    let closest: ZoneSummary | null = null;
    let bestDist = 28 / Math.sqrt(zoom);
    for (const z of zoneNodesRef.current) {
      const d = Math.hypot(z.sx - wx, z.sy - wy);
      if (d < bestDist) {
        bestDist = d;
        closest = z;
      }
    }

    if (closest) {
      setHoveredZone({
        data: closest,
        xPct: Math.min(64, Math.max(4, (sx / CANVAS_SIZE) * 100)),
        yPct: Math.min(72, Math.max(6, (sy / CANVAS_SIZE) * 100)),
      });
    } else {
      setHoveredZone(null);
    }
  };

  return (
    <div className="prep-layout">
      {/* SCOPED_SCRIM_DRILL_CARD */}
      <div className="card" style={{ marginBottom: 18, display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: 16 }}>
        <div>
          <div className="card-title">Setup Volume vs. Filtered Pool</div>
          <div className="card-sub">
            {castsA.length.toLocaleString()} observed 5 Hz casts ({selectedTeam === "ALL" ? "All Teams" : selectedTeam} · {selectedMap === "ALL" ? "All Maps" : selectedMap}) · Cast origins observed; landing zones inferred.
          </div>
        </div>
        <div>
          <div className="card-title">Scrim Drill</div>
          <div className="card-sub">
            Replicate the highest-frequency opening utility in custom VOD review, check early rotation timing, and pair with Operator start positions.
          </div>
        </div>
      </div>
      <div className="prep-header card">
        <div>
          <div className="hero-eyebrow" style={{ marginBottom: 4 }}>
            <span className="evidence-dot" />
            HEAD-TO-HEAD ANTI-STRAT DOSSIER
          </div>
          <h1 style={{ fontSize: 24, fontFamily: 'var(--font-display)' }}>
            {teamA} vs. {teamB} — {formatLabel(prepMap)}
          </h1>
          <p style={{ fontSize: 13, color: 'var(--text-muted)', marginTop: 4 }}>
            Hover any callout ring on the map to inspect cast counts, clash intensity, and top
            abilities.
          </p>
        </div>

        <button
          type="button"
          className="primary-btn no-print"
          onClick={() => window.print()}
        >
          <Printer size={15} /> Print / Save PDF Dossier
        </button>
      </div>

      <div className="subfilter-bar card no-print">
        <div className="filter-group">
          <span className="filter-label">Your Team</span>
          <select
            className="select-input"
            value={teamA}
            onChange={(e) => setTeamA(e.target.value)}
          >
            {teams.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>

          <span className="filter-label">Opponent</span>
          <select
            className="select-input"
            value={teamB}
            onChange={(e) => setTeamB(e.target.value)}
          >
            {teams.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>

          <span className="filter-label">Map</span>
          <select
            className="select-input"
            value={prepMap}
            onChange={(e) => setPrepMap(e.target.value)}
          >
            {maps.map((m) => (
              <option key={m} value={m}>
                {formatLabel(m)}
              </option>
            ))}
          </select>
        </div>

        <div className="side-segmented">
          <button
            type="button"
            className={scenario === 'a_atk_vs_b_def' ? 'active def' : ''}
            onClick={() => setScenario('a_atk_vs_b_def')}
          >
            {teamA} Atk vs {teamB} Def
          </button>
          <button
            type="button"
            className={scenario === 'a_def_vs_b_atk' ? 'active atk' : ''}
            onClick={() => setScenario('a_def_vs_b_atk')}
          >
            {teamA} Def vs {teamB} Atk
          </button>
        </div>
      </div>

      <div className="utility-grid">
        <div className="card canvas-card">
          <div className="canvas-header">
            <div>
              <div className="card-title">
                <Swords size={14} style={{ verticalAlign: -2, marginRight: 6 }} />
                Head-to-Head Collision Map
              </div>
              <div className="card-sub" style={{ marginBottom: 0 }}>
                <span style={{ color: '#64e2c8' }}>
                  ● {teamA} ({sideA === 'attacker' ? 'Atk' : 'Def'})
                </span>
                {' · '}
                <span style={{ color: '#e85b64' }}>
                  ● {teamB} ({sideB === 'attacker' ? 'Atk' : 'Def'})
                </span>
                {' · '}
                <span style={{ color: '#f5b942' }}>⊕ {teamB} Operator</span>
              </div>
            </div>
            <span className="badge accent">
              {castsA.length} vs {castsB.length} casts
            </span>
          </div>

          <div className="canvas-wrap" style={{ position: 'relative' }}>
            <div className="canvas-zoom-controls no-print" role="group" aria-label="Map zoom controls">
              <button
                type="button"
                className="zoom-btn"
                onClick={() => applyZoomAt(zoom / 1.4)}
                disabled={zoom <= MIN_ZOOM}
                title="Zoom out"
              >
                −
              </button>
              <button
                type="button"
                className="zoom-readout"
                onClick={() => applyZoomAt(1)}
                title="Reset zoom"
              >
                {Math.round(zoom * 100)}%
              </button>
              <button
                type="button"
                className="zoom-btn"
                onClick={() => applyZoomAt(zoom * 1.4)}
                disabled={zoom >= MAX_ZOOM}
                title="Zoom in"
              >
                +
              </button>
            </div>
            <canvas
              ref={canvasRef}
              className="tactical-canvas"
              style={{
                cursor: dragRef.current.active
                  ? 'grabbing'
                  : hoveredZone
                    ? 'pointer'
                    : zoom > 1
                      ? 'grab'
                      : 'crosshair',
              }}
              onWheel={handleWheel}
              onMouseDown={handleMouseDown}
              onMouseUp={handleMouseUp}
              onMouseMove={handleCanvasMove}
              onMouseLeave={() => {
                handleMouseUp();
                setHoveredZone(null);
              }}
            />

            {hoveredZone && (
              <div
                className="canvas-tooltip"
                style={{
                  left: `${hoveredZone.xPct}%`,
                  top: `${hoveredZone.yPct}%`,
                  minWidth: 210,
                }}
              >
                <div className="ct-head">
                  <strong>{hoveredZone.data.zone}</strong>
                  {hoveredZone.data.countA > 0 && hoveredZone.data.countB > 0 ? (
                    <span style={{ color: '#f5b942', fontWeight: 700 }}>CLASH</span>
                  ) : (
                    <span style={{ color: '#9aa6b8' }}>SINGLE-SIDE</span>
                  )}
                </div>
                <div className="ct-meta" style={{ marginTop: 6 }}>
                  <div style={{ color: '#64e2c8' }}>
                    {teamA}: <strong>{hoveredZone.data.countA}</strong> casts
                    {hoveredZone.data.topAbilityA
                      ? ` · ${formatLabel(hoveredZone.data.topAbilityA)}`
                      : ''}
                  </div>
                  <div style={{ color: '#e85b64', marginTop: 2 }}>
                    {teamB}: <strong>{hoveredZone.data.countB}</strong> casts
                    {hoveredZone.data.topAbilityB
                      ? ` · ${formatLabel(hoveredZone.data.topAbilityB)}`
                      : ''}
                  </div>
                  {hoveredZone.data.opsBCount > 0 && (
                    <div style={{ color: '#f5b942', marginTop: 2 }}>
                      Op anchors: <strong>{hoveredZone.data.opsBCount}</strong>
                      {hoveredZone.data.topAgentB
                        ? ` · ${formatLabel(hoveredZone.data.topAgentB)}`
                        : ''}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>

          {collisionZones.length > 0 && (
            <div className="counter-box">
              <div className="counter-head">
                <span className="counter-tag">
                  <Zap size={12} /> PRIMARY COLLISION
                </span>
                <strong>
                  Highest overlap at {collisionZones[0].zone} ({teamA}:{' '}
                  {collisionZones[0].countA} · {teamB}: {collisionZones[0].countB})
                </strong>
              </div>
              <p>
                Both teams invest heavy utility into {collisionZones[0].zone}. Prepare a
                dedicated counter-protocol here—or fake {collisionZones[0].zone} to draw{' '}
                {teamB}&apos;s anchor utility before hitting the weaker lane.
              </p>
            </div>
          )}
        </div>

        <div className="evidence-rail">
          <div className="card">
            <div className="card-title">
              <AlertTriangle
                size={14}
                style={{ verticalAlign: -2, marginRight: 6, color: '#f5b942' }}
              />
              Top Choke-Point Collisions
            </div>
            <div className="card-sub">
              Zones where {teamA} and {teamB} overlap most on {formatLabel(prepMap)}
            </div>
            {collisionZones.length > 0 ? (
              <div className="sector-list">
                {collisionZones.map((z, idx) => (
                  <div
                    key={z.zone}
                    className="collision-item"
                    onMouseEnter={() =>
                      setHoveredZone({ data: z, xPct: 32, yPct: 36 })
                    }
                    onMouseLeave={() => setHoveredZone(null)}
                  >
                    <div className="sector-meta">
                      <span>
                        <strong style={{ color: '#f5b942' }}>#{idx + 1}</strong> {z.zone}
                      </span>
                      <span style={{ fontFamily: 'var(--font-mono)', fontSize: 11.5 }}>
                        <strong style={{ color: '#64e2c8' }}>{z.countA}</strong> vs{' '}
                        <strong style={{ color: '#e85b64' }}>{z.countB}</strong>
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="card-sub">
                Not enough overlapping casts between these two teams on {formatLabel(prepMap)}.
              </div>
            )}
          </div>

          <div className="card">
            <div className="card-title">
              <Crosshair
                size={14}
                style={{ verticalAlign: -2, marginRight: 6, color: '#f5b942' }}
              />
              {teamB} Operator Alert ({sideB === 'defender' ? 'Defense' : 'Attack'})
            </div>
            {oppOpSummary ? (
              <div style={{ marginTop: 8, display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div className="ability-cell" style={{ gap: 10 }}>
                  {getAgentIcon(valAgents, oppOpSummary.topAgent) && (
                    <img
                      src={getAgentIcon(valAgents, oppOpSummary.topAgent)!}
                      alt={oppOpSummary.topAgent}
                      className="agent-avatar"
                      style={{ width: 32, height: 32 }}
                    />
                  )}
                  <div>
                    <div style={{ fontWeight: 700, fontSize: 15 }}>
                      {oppOpSummary.topPlayer} ({formatLabel(oppOpSummary.topAgent)})
                    </div>
                    <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                      {oppOpSummary.totalRounds} Op rounds on {formatLabel(prepMap)}
                      {oppOpSummary.winRate !== null
                        ? ` · ${oppOpSummary.winRate}% Win Rate`
                        : ''}
                    </div>
                  </div>
                </div>
                <div className="card-sub" style={{ marginBottom: 0 }}>
                  Amber crosshairs on the map mark {teamB}&apos;s exact freeze-time Op
                  positions. Save flash or drone utility to clear those first-contact angles.
                </div>
              </div>
            ) : (
              <div className="card-sub" style={{ marginTop: 6, marginBottom: 0 }}>
                No {sideB} Operator rounds recorded for {teamB} on {formatLabel(prepMap)} in this
                filter.
              </div>
            )}
          </div>

          <div className="card">
            <div className="card-title">
              <Flame size={14} style={{ verticalAlign: -2, marginRight: 6 }} />
              {teamB} Key Utility to Respect
            </div>
            <div className="card-sub">
              Most-cast {sideB} abilities by {teamB} on {formatLabel(prepMap)}
            </div>
            <table className="data-table">
              <thead>
                <tr>
                  <th>Player</th>
                  <th>Ability</th>
                  <th>Casts</th>
                </tr>
              </thead>
              <tbody>
                {oppThreats.map((t) => {
                  const abIcon = getAbilityIcon(valAgents, t.agent, t.ability);
                  const agIcon = getAgentIcon(valAgents, t.agent);
                  return (
                    <tr key={`${t.player}-${t.ability}`}>
                      <td>
                        <span className="ability-cell" style={{ gap: 6 }}>
                          {agIcon && (
                            <img src={agIcon} alt={t.agent} className="agent-avatar" />
                          )}
                          <strong>{t.player}</strong>
                        </span>
                      </td>
                      <td>
                        <span className="ability-cell">
                          {abIcon && (
                            <span className="ability-icon-wrap">
                              <img src={abIcon} alt={t.ability} className="ability-icon" />
                            </span>
                          )}
                          <span>{formatLabel(t.ability)}</span>
                        </span>
                      </td>
                      <td>
                        <strong>{t.count}</strong>
                      </td>
                    </tr>
                  );
                })}
                {oppThreats.length === 0 && (
                  <tr>
                    <td colSpan={3} style={{ color: '#8b95a7' }}>
                      No {sideB} casts recorded for {teamB} on this map.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          {h2hGames.length > 0 && (
            <div className="card">
              <div className="card-title">
                <Shield size={14} style={{ verticalAlign: -2, marginRight: 6 }} />
                Prior Head-to-Head on {formatLabel(prepMap)}
              </div>
              <div className="sector-list" style={{ marginTop: 8 }}>
                {h2hGames.map((g) => (
                  <div key={g.game_id} className="collision-item">
                    <div className="sector-meta">
                      <span>
                        {g.team1_name} vs {g.team2_name}
                      </span>
                      <strong>
                        {g.team1_score}–{g.team2_score} <small>({g.date})</small>
                      </strong>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
      {/* Printable-Only Tournament Coach Sheet */}
      <section className="print-only-sheet" aria-label="Printable Coach Dossier">
        <div className="print-sheet-header">
          <div>
            <div className="print-eyebrow">SCOPE · TOURNAMENT ANTI-STRAT BRIEF</div>
            <h2>
              {teamA} vs. {teamB} — {formatLabel(prepMap)}
            </h2>
            <div className="print-sub">
              Scenario: {scenario === 'a_atk_vs_b_def' ? `${teamA} Attack vs ${teamB} Defense` : `${teamA} Defense vs ${teamB} Attack`}
              {selectedPatch !== 'ALL' ? ` · Patch ${selectedPatch}` : ''}
            </div>
          </div>
          <div className="print-kpi-row">
            <div className="print-kpi">
              <span>{teamA} Casts</span>
              <strong>{castsA.length}</strong>
            </div>
            <div className="print-kpi">
              <span>{teamB} Casts</span>
              <strong>{castsB.length}</strong>
            </div>
            <div className="print-kpi">
              <span>Clash Zones</span>
              <strong>{collisionZones.length}</strong>
            </div>
            <div className="print-kpi">
              <span>{teamB} Op Rounds</span>
              <strong>{opsB.length}</strong>
            </div>
          </div>
        </div>

        <div className="print-grid-2">
          <div className="print-card">
            <h3>Round-by-Round Stats Plan</h3>
            <ul>
              <li>
                <strong>Pistol &amp; Anti-Eco (Rds 1–3, 13–15):</strong> Anchor early vision on{' '}
                {collisionZones[0]?.zone ?? formatLabel(prepMap)} ({collisionZones[0]?.countB ?? 0}{' '}
                opponent casts logged) and punish uncoordinated site stacks.
              </li>
              <li>
                <strong>Gun Rounds — Default (0:00–0:35):</strong> Burn{' '}
                {oppThreats[0] ? `${oppThreats[0].player}'s ${formatLabel(oppThreats[0].ability)}` : 'opponent utility'}{' '}
                with 15–20s contact/bait pressure before committing entry util.
              </li>
              <li>
                <strong>Mid-Round Execute (0:35–1:00):</strong>{' '}
                {collisionZones[1]
                  ? `Split or rotate off ${collisionZones[0]?.zone} toward ${collisionZones[1].zone} (${collisionZones[1].countA} vs ${collisionZones[1].countB}) if early stall lands.`
                  : `Convert utility trade into a fast site hit on the opposite lane.`}
              </li>
              <li>
                <strong>Operator Protocols:</strong>{' '}
                {oppOpSummary
                  ? `Respect ${oppOpSummary.topPlayer} (${formatLabel(oppOpSummary.topAgent)})${
                      oppOpSummary.winRate !== null ? ` — ${oppOpSummary.winRate}% Op win rate` : ''
                    }; double-flash or smoke first-contact sightlines.`
                  : 'No heavy Op trend flagged; play normal trade spacing.'}
              </li>
            </ul>
          </div>

          <div className="print-card">
            <h3>Brief &amp; Counter-Call Ideas</h3>
            <ul>
              <li>
                <strong>Fake / Bait Concept:</strong> Stage 2 players + 1 smoke at{' '}
                {collisionZones[0]?.zone ?? 'primary choke'} to pull{' '}
                {teamB}&apos;s rotation, then hard-commit the weak side.
              </li>
              <li>
                <strong>Anti-Retake Setup:</strong> Hold crossfires instead of 1v1 peeks; save 1
                molly/lineup for post-plant denial.
              </li>
              <li>
                <strong>Economy Pivot:</strong> On force/eco buys, stack{' '}
                {collisionZones[0]?.zone ?? 'key lane'} for early numbers and play for rifle
                drops.
              </li>
              <li>
                <strong>Timeout Trigger:</strong> Call tactical pause after losing 2 consecutive
                conversions in {collisionZones[0]?.zone ?? 'your primary clash zone'}.
              </li>
            </ul>
          </div>
        </div>
      </section>
    </div>
  );
}
