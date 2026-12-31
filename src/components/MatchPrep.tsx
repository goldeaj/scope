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

const CANVAS_SIZE = 560;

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

  const [valMaps, setValMaps] = useState<Record<string, ValorantMapMeta>>({});
  const [valAgents, setValAgents] = useState<Record<string, ValorantAgentAssets>>({});
  const [mapImage, setMapImage] = useState<HTMLImageElement | null>(null);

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
  }, [selectedTeam, teams]);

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

  // Compute zone collisions between Team A and Team B
  const collisionZones = useMemo(() => {
    const callouts = activeMapMeta?.callouts ?? [];
    const mapA = new Map<string, { count: number; sumX: number; sumY: number }>();
    const mapB = new Map<string, { count: number; sumX: number; sumY: number }>();

    for (const c of castsA) {
      const z = getNearestCallout(c.x, c.y, callouts);
      const cur = mapA.get(z) ?? { count: 0, sumX: 0, sumY: 0 };
      cur.count += 1;
      cur.sumX += c.x;
      cur.sumY += c.y;
      mapA.set(z, cur);
    }
    for (const c of castsB) {
      const z = getNearestCallout(c.x, c.y, callouts);
      const cur = mapB.get(z) ?? { count: 0, sumX: 0, sumY: 0 };
      cur.count += 1;
      cur.sumX += c.x;
      cur.sumY += c.y;
      mapB.set(z, cur);
    }

    const allZones = new Set([...mapA.keys(), ...mapB.keys()]);
    const rows = Array.from(allZones)
      .map((zone) => {
        const a = mapA.get(zone);
        const b = mapB.get(zone);
        const countA = a?.count ?? 0;
        const countB = b?.count ?? 0;
        const total = countA + countB;
        const cx = ((a?.sumX ?? 0) + (b?.sumX ?? 0)) / Math.max(1, total);
        const cy = ((a?.sumY ?? 0) + (b?.sumY ?? 0)) / Math.max(1, total);
        return {
          zone,
          countA,
          countB,
          collisionScore: Math.min(countA, countB) * 2 + total * 0.25,
          cx,
          cy,
        };
      })
      .filter((r) => r.countA > 0 && r.countB > 0)
      .sort((x, y) => y.collisionScore - x.collisionScore)
      .slice(0, 4);

    return rows;
  }, [castsA, castsB, activeMapMeta]);

  // Opponent top utility threats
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

  // Opponent Operator threat summary
  const oppOpSummary = useMemo(() => {
    if (opsB.length === 0) return null;
    const byPlayer = new Map<string, { player: string; agent: string; rounds: number; wins: number; decided: number }>();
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

  // Head-to-head map record if they played each other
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

  // Render Head-to-Head Collision Canvas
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

    const useMinimap = Boolean(activeMapMeta && mapImage);
    const proj = makeProjector(size, useMinimap ? activeMapMeta : null, bounds);

    if (proj.mode === 'minimap' && mapImage) {
      ctx.save();
      ctx.globalAlpha = 0.85;
      ctx.drawImage(mapImage, proj.pad, proj.pad, proj.drawSize, proj.drawSize);
      ctx.restore();
    } else if (proj.mode === 'bounds') {
      ctx.strokeStyle = 'rgba(100, 226, 200, 0.25)';
      ctx.strokeRect(proj.ox, size - proj.oy - proj.drawH, proj.drawW, proj.drawH);
    }

    // Team A utility density (Cyan / Teal)
    if (castsA.length > 0) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const alpha = Math.max(0.03, Math.min(0.2, 10 / Math.sqrt(castsA.length)));
      for (const c of castsA) {
        const { px, py } = proj.toCanvas(c.x, c.y);
        const grad = ctx.createRadialGradient(px, py, 0, px, py, 19);
        grad.addColorStop(0, `rgba(100, 226, 200, ${alpha})`);
        grad.addColorStop(1, 'rgba(100, 226, 200, 0)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(px, py, 19, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    // Team B utility density (Coral Red)
    if (castsB.length > 0) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const alpha = Math.max(0.03, Math.min(0.2, 10 / Math.sqrt(castsB.length)));
      for (const c of castsB) {
        const { px, py } = proj.toCanvas(c.x, c.y);
        const grad = ctx.createRadialGradient(px, py, 0, px, py, 19);
        grad.addColorStop(0, `rgba(232, 91, 100, ${alpha})`);
        grad.addColorStop(1, 'rgba(232, 91, 100, 0)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(px, py, 19, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    // Team B Operator starting positions (Amber crosshairs)
    for (const o of opsB) {
      if (o.x === null || o.y === null) continue;
      const { px, py } = proj.toCanvas(o.x, o.y);
      ctx.save();
      ctx.strokeStyle = '#f5b942';
      ctx.fillStyle = 'rgba(245, 185, 66, 0.22)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(px, py, 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(px - 9, py);
      ctx.lineTo(px + 9, py);
      ctx.moveTo(px, py - 9);
      ctx.lineTo(px, py + 9);
      ctx.stroke();
      ctx.restore();
    }

    // Highlight Top Collision Hotspots
    collisionZones.slice(0, 3).forEach((z, idx) => {
      const { px, py } = proj.toCanvas(z.cx, z.cy);
      ctx.save();
      ctx.strokeStyle = '#f5b942';
      ctx.lineWidth = 1.8;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.arc(px, py, 22, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);

      const label = `CLASH #${idx + 1}: ${z.zone.toUpperCase()}`;
      ctx.font = '700 9.5px "JetBrains Mono", monospace';
      const tw = ctx.measureText(label).width;
      const rx = Math.min(size - tw - 16, Math.max(8, px - tw / 2 - 6));
      const ry = Math.max(10, py - 34);
      ctx.fillStyle = 'rgba(13, 16, 22, 0.92)';
      ctx.beginPath();
      ctx.roundRect(rx, ry, tw + 12, 18, 4);
      ctx.fill();
      ctx.strokeStyle = 'rgba(245, 185, 66, 0.7)';
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.fillStyle = '#f5b942';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, rx + 6, ry + 9.5);
      ctx.restore();
    });
  }, [bounds, activeMapMeta, mapImage, castsA, castsB, opsB, collisionZones]);

  return (
    <div className="prep-layout">
      {/* Header & Print CTA */}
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
            Overlays both teams&apos; utility setups and Operator angles to expose choke-point
            collisions and generate a printable IGL match brief.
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

      {/* Matchup Controls (hidden when printing) */}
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

      {/* Main Split: Collision Map + Anti-Strat Brief */}
      <div className="utility-grid">
        <div className="card canvas-card">
          <div className="canvas-header">
            <div>
              <div className="card-title">
                <Swords size={14} style={{ verticalAlign: -2, marginRight: 6 }} />
                Head-to-Head Collision Map
              </div>
              <div className="card-sub" style={{ marginBottom: 0 }}>
                <span style={{ color: '#64e2c8' }}>● {teamA} ({sideA === 'attacker' ? 'Atk' : 'Def'})</span>
                {' · '}
                <span style={{ color: '#e85b64' }}>● {teamB} ({sideB === 'attacker' ? 'Atk' : 'Def'})</span>
                {' · '}
                <span style={{ color: '#f5b942' }}>⊕ {teamB} Operator</span>
              </div>
            </div>
            <span className="badge accent">
              {castsA.length} vs {castsB.length} casts
            </span>
          </div>

          <div className="canvas-wrap">
            <canvas ref={canvasRef} className="tactical-canvas" />
          </div>

          {collisionZones.length > 0 && (
            <div className="counter-box">
              <div className="counter-head">
                <span className="counter-tag">
                  <Zap size={12} /> PRIMARY COLLISION
                </span>
                <strong>
                  Highest overlap at {collisionZones[0].zone} ({teamA}: {collisionZones[0].countA} · {teamB}: {collisionZones[0].countB})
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
          {/* Collision Zones Breakdown */}
          <div className="card">
            <div className="card-title">
              <AlertTriangle size={14} style={{ verticalAlign: -2, marginRight: 6, color: '#f5b942' }} />
              Top Choke-Point Collisions
            </div>
            <div className="card-sub">
              Zones where {teamA} and {teamB} overlap most on {formatLabel(prepMap)}
            </div>
            {collisionZones.length > 0 ? (
              <div className="sector-list">
                {collisionZones.map((z, idx) => (
                  <div key={z.zone} className="collision-item">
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

          {/* Opponent Operator Alert */}
          <div className="card">
            <div className="card-title">
              <Crosshair size={14} style={{ verticalAlign: -2, marginRight: 6, color: '#f5b942' }} />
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
                      {oppOpSummary.winRate !== null ? ` · ${oppOpSummary.winRate}% Win Rate` : ''}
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
                No {sideB} Operator rounds recorded for {teamB} on {formatLabel(prepMap)} in this filter.
              </div>
            )}
          </div>

          {/* Opponent Top Utility Threats */}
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
                          {agIcon && <img src={agIcon} alt={t.agent} className="agent-avatar" />}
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
    </div>
  );
}
