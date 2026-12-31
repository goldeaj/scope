import { useEffect, useMemo, useRef, useState } from 'react';
import { Compass, Eye, Flame, Info, Layers, Map as MapIcon, Target } from 'lucide-react';
import type { AbilityCast, MapBounds } from '../types/scope';
import {
  fetchValorantMaps,
  loadMapImage,
  makeProjector,
  type ValorantMapMeta,
} from '../utils/valorantMaps';

interface UtilityIntelligenceProps {
  casts: AbilityCast[];
  mapBounds: Record<string, MapBounds>;
  selectedTeam: string;
  selectedMap: string;
  onSelectMap: (map: string) => void;
}

function formatLabel(slug: string): string {
  return slug
    .split('-')
    .map((w) => (w ? w[0].toUpperCase() + w.slice(1) : ''))
    .join(' ');
}

const SECTOR_NAMES = [
  ['North-West', 'North-Mid', 'North-East'],
  ['West', 'Center', 'East'],
  ['South-West', 'South-Mid', 'South-East'],
];

export default function UtilityIntelligence({
  casts,
  mapBounds,
  selectedTeam,
  selectedMap,
  onSelectMap,
}: UtilityIntelligenceProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const [valMaps, setValMaps] = useState<Record<string, ValorantMapMeta>>({});
  const [mapImage, setMapImage] = useState<HTMLImageElement | null>(null);

  const [selectedPlayer, setSelectedPlayer] = useState<string>('ALL');
  const [selectedAgent, setSelectedAgent] = useState<string>('ALL');
  const [selectedAbility, setSelectedAbility] = useState<string>('ALL');
  const [onlyHighRate, setOnlyHighRate] = useState<boolean>(false);

  const [showMinimap, setShowMinimap] = useState<boolean>(true);
  const [showHeatmap, setShowHeatmap] = useState<boolean>(true);
  const [showVectors, setShowVectors] = useState<boolean>(true);
  const [showInferredRays, setShowInferredRays] = useState<boolean>(false);

  useEffect(() => {
    fetchValorantMaps().then(setValMaps);
  }, []);

  const mapCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const c of casts) {
      if (mapBounds[c.map]) {
        counts.set(c.map, (counts.get(c.map) ?? 0) + 1);
      }
    }
    return Array.from(counts.entries()).sort((a, b) => b[1] - a[1]);
  }, [casts, mapBounds]);

  const activeMap = useMemo(() => {
    if (selectedMap !== 'ALL' && mapBounds[selectedMap]) return selectedMap;
    return mapCounts[0]?.[0] ?? Object.keys(mapBounds)[0] ?? '';
  }, [selectedMap, mapBounds, mapCounts]);

  const activeMapMeta = valMaps[activeMap.toLowerCase()] ?? null;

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

  const mapCasts = useMemo(
    () => casts.filter((c) => c.map === activeMap),
    [casts, activeMap]
  );

  const players = useMemo(
    () => Array.from(new Set(mapCasts.map((c) => c.player))).sort(),
    [mapCasts]
  );
  const agents = useMemo(
    () => Array.from(new Set(mapCasts.map((c) => c.agent))).sort(),
    [mapCasts]
  );
  const abilities = useMemo(
    () =>
      Array.from(
        new Set(
          mapCasts
            .filter((c) => selectedAgent === 'ALL' || c.agent === selectedAgent)
            .map((c) => c.ability)
        )
      ).sort(),
    [mapCasts, selectedAgent]
  );

  useEffect(() => {
    if (selectedPlayer !== 'ALL' && !players.includes(selectedPlayer)) {
      setSelectedPlayer('ALL');
    }
  }, [players, selectedPlayer]);

  useEffect(() => {
    if (selectedAgent !== 'ALL' && !agents.includes(selectedAgent)) {
      setSelectedAgent('ALL');
    }
  }, [agents, selectedAgent]);

  useEffect(() => {
    if (selectedAbility !== 'ALL' && !abilities.includes(selectedAbility)) {
      setSelectedAbility('ALL');
    }
  }, [abilities, selectedAbility]);

  const visibleCasts = useMemo(() => {
    return mapCasts.filter((c) => {
      if (selectedPlayer !== 'ALL' && c.player !== selectedPlayer) return false;
      if (selectedAgent !== 'ALL' && c.agent !== selectedAgent) return false;
      if (selectedAbility !== 'ALL' && c.ability !== selectedAbility) return false;
      if (onlyHighRate && c.rate_hz < 5) return false;
      return true;
    });
  }, [mapCasts, selectedPlayer, selectedAgent, selectedAbility, onlyHighRate]);

  const bounds = mapBounds[activeMap];

  const sectorStats = useMemo(() => {
    if (!bounds || visibleCasts.length === 0) return [];
    const width = Math.max(1, bounds.max.x - bounds.min.x);
    const height = Math.max(1, bounds.max.y - bounds.min.y);
    const counts = new Map<string, number>();

    for (const c of visibleCasts) {
      const nx = Math.min(0.999, Math.max(0, (c.x - bounds.min.x) / width));
      const ny = Math.min(0.999, Math.max(0, (c.y - bounds.min.y) / height));
      const col = Math.floor(nx * 3);
      const row = 2 - Math.floor(ny * 3);
      const label = SECTOR_NAMES[row][col];
      counts.set(label, (counts.get(label) ?? 0) + 1);
    }

    return Array.from(counts.entries())
      .map(([zone, count]) => ({
        zone,
        count,
        pct: Math.round((count / visibleCasts.length) * 100),
      }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 5);
  }, [visibleCasts, bounds]);

  const topCombos = useMemo(() => {
    const map = new Map<string, { player: string; agent: string; ability: string; count: number }>();
    for (const c of visibleCasts) {
      const key = `${c.player}|${c.agent}|${c.ability}`;
      const existing = map.get(key);
      if (existing) {
        existing.count += 1;
      } else {
        map.set(key, { player: c.player, agent: c.agent, ability: c.ability, count: 1 });
      }
    }
    return Array.from(map.values())
      .sort((a, b) => b.count - a.count)
      .slice(0, 6);
  }, [visibleCasts]);

  const uniqueGames = useMemo(
    () => new Set(visibleCasts.map((c) => c.game_id)).size,
    [visibleCasts]
  );

  const highRatePct = useMemo(() => {
    if (visibleCasts.length === 0) return 0;
    const hz5 = visibleCasts.filter((c) => c.rate_hz === 5).length;
    return Math.round((hz5 / visibleCasts.length) * 100);
  }, [visibleCasts]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !bounds) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const size = 640;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = size * dpr;
    canvas.height = size * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    ctx.fillStyle = '#0d1016';
    ctx.fillRect(0, 0, size, size);

    const useMinimap = Boolean(showMinimap && activeMapMeta && mapImage);
    const proj = makeProjector(size, useMinimap ? activeMapMeta : null, bounds);

    if (proj.mode === 'minimap' && mapImage && activeMapMeta) {
      ctx.save();
      ctx.globalAlpha = 0.72;
      ctx.drawImage(mapImage, proj.pad, proj.pad, proj.drawSize, proj.drawSize);
      ctx.restore();

      // Subtle site labels (A / B / C) from official callouts
      const siteCallouts = activeMapMeta.callouts.filter(
        (c) => c.regionName.toLowerCase() === 'site' && ['A', 'B', 'C'].includes(c.superRegionName)
      );
      ctx.font = '700 13px -apple-system, Inter, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      for (const s of siteCallouts) {
        const { px, py } = proj.toCanvas(s.location.x, s.location.y);
        ctx.fillStyle = 'rgba(16, 18, 22, 0.78)';
        ctx.beginPath();
        ctx.arc(px, py, 12, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = 'rgba(238, 242, 248, 0.45)';
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.fillStyle = '#eef2f8';
        ctx.fillText(s.superRegionName, px, py + 0.5);
      }
      ctx.textBaseline = 'alphabetic';
    } else if (proj.mode === 'bounds') {
      ctx.strokeStyle = 'rgba(57, 152, 255, 0.22)';
      ctx.lineWidth = 1;
      ctx.strokeRect(proj.ox, size - proj.oy - proj.drawH, proj.drawW, proj.drawH);

      ctx.strokeStyle = 'rgba(139, 149, 167, 0.14)';
      ctx.setLineDash([4, 4]);
      for (let i = 1; i <= 2; i++) {
        const gx = proj.ox + (proj.drawW / 3) * i;
        ctx.beginPath();
        ctx.moveTo(gx, size - proj.oy - proj.drawH);
        ctx.lineTo(gx, size - proj.oy);
        ctx.stroke();

        const gy = size - proj.oy - (proj.drawH / 3) * i;
        ctx.beginPath();
        ctx.moveTo(proj.ox, gy);
        ctx.lineTo(proj.ox + proj.drawW, gy);
        ctx.stroke();
      }
      ctx.setLineDash([]);

      ctx.fillStyle = 'rgba(139, 149, 167, 0.28)';
      ctx.font = '600 10px -apple-system, Inter, sans-serif';
      ctx.textAlign = 'center';
      for (let r = 0; r < 3; r++) {
        for (let col = 0; col < 3; col++) {
          const cx = proj.ox + (proj.drawW / 3) * (col + 0.5);
          const cy = size - proj.oy - proj.drawH + (proj.drawH / 3) * (r + 0.5);
          ctx.fillText(SECTOR_NAMES[r][col].toUpperCase(), cx, cy);
        }
      }
    }

    // Layer 1: Observed Cast Heatmap
    if (showHeatmap && visibleCasts.length > 0) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const radius = visibleCasts.length > 600 ? 18 : 26;
      const alpha = Math.max(0.04, Math.min(0.28, 20 / Math.sqrt(visibleCasts.length)));

      for (const c of visibleCasts) {
        const { px, py } = proj.toCanvas(c.x, c.y);
        const grad = ctx.createRadialGradient(px, py, 0, px, py, radius);
        if (c.side === 'attacker') {
          grad.addColorStop(0, `rgba(242, 95, 107, ${alpha})`);
          grad.addColorStop(0.55, `rgba(245, 185, 66, ${alpha * 0.55})`);
          grad.addColorStop(1, 'rgba(242, 95, 107, 0)');
        } else {
          grad.addColorStop(0, `rgba(57, 152, 255, ${alpha})`);
          grad.addColorStop(0.55, `rgba(45, 212, 164, ${alpha * 0.55})`);
          grad.addColorStop(1, 'rgba(57, 152, 255, 0)');
        }
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(px, py, radius, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    const step = visibleCasts.length > 1500 ? Math.ceil(visibleCasts.length / 1500) : 1;

    // Layer 3: Inferred Aim Projection Rays (1100 cm projected in true game space)
    if (showInferredRays) {
      ctx.save();
      ctx.strokeStyle = 'rgba(245, 185, 66, 0.45)';
      ctx.lineWidth = 1.1;
      ctx.setLineDash([4, 4]);
      const rayGameUnits = 1100;
      for (let i = 0; i < visibleCasts.length; i += step) {
        const c = visibleCasts[i];
        const start = proj.toCanvas(c.x, c.y);
        const end = proj.toCanvas(c.x + c.vx * rayGameUnits, c.y + c.vy * rayGameUnits);
        ctx.beginPath();
        ctx.moveTo(start.px, start.py);
        ctx.lineTo(end.px, end.py);
        ctx.stroke();
      }
      ctx.restore();
    }

    // Layer 2: Observed Cast Points + Aim Direction Ticks
    if (showVectors) {
      for (let i = 0; i < visibleCasts.length; i += step) {
        const c = visibleCasts[i];
        const { px, py } = proj.toCanvas(c.x, c.y);
        const { ux, uy } = proj.toUnitVector(c.vx, c.vy);
        const color = c.side === 'attacker' ? '#f25f6b' : '#3998ff';

        ctx.strokeStyle =
          c.side === 'attacker'
            ? 'rgba(242, 95, 107, 0.8)'
            : 'rgba(57, 152, 255, 0.8)';
        ctx.lineWidth = 1.3;
        ctx.beginPath();
        ctx.moveTo(px, py);
        ctx.lineTo(px + ux * 14, py + uy * 14);
        ctx.stroke();

        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(px, py, 2.5, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Clean footer pill inside canvas
    ctx.fillStyle = 'rgba(13, 16, 22, 0.78)';
    ctx.fillRect(0, size - 28, size, 28);
    ctx.fillStyle = '#8b95a7';
    ctx.font = '600 11px -apple-system, Inter, sans-serif';
    ctx.textAlign = 'left';
    const modeLabel = useMinimap
      ? 'OFFICIAL MINIMAP TRANSFORM'
      : `GRID BOUNDS X[${Math.round(bounds.min.x)}..${Math.round(bounds.max.x)}] Y[${Math.round(bounds.min.y)}..${Math.round(bounds.max.y)}]`;
    ctx.fillText(`${activeMap.toUpperCase()}  ·  ${modeLabel}`, 14, size - 10);
  }, [
    bounds,
    visibleCasts,
    showHeatmap,
    showVectors,
    showInferredRays,
    showMinimap,
    activeMap,
    activeMapMeta,
    mapImage,
  ]);

  return (
    <div className="utility-layout">
      <div className="page-header">
        <h1>
          Utility Intelligence — {activeMap ? formatLabel(activeMap) : 'Select Map'}
        </h1>
        <p>
          Observed 3D cast positions and aim vectors for{' '}
          <strong>{selectedTeam === 'ALL' ? 'All Teams' : selectedTeam}</strong>.
          Toggle inferred landing rays separately to keep observed vs. estimated layers clear.
        </p>
      </div>

      <div className="subfilter-bar card">
        <div className="filter-group">
          <select
            className="select-input"
            value={activeMap}
            onChange={(e) => onSelectMap(e.target.value)}
          >
            {mapCounts.map(([m, count]) => (
              <option key={m} value={m}>
                {formatLabel(m)} ({count} casts)
              </option>
            ))}
          </select>

          <select
            className="select-input"
            value={selectedPlayer}
            onChange={(e) => setSelectedPlayer(e.target.value)}
          >
            <option value="ALL">All Players ({players.length})</option>
            {players.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>

          <select
            className="select-input"
            value={selectedAgent}
            onChange={(e) => {
              setSelectedAgent(e.target.value);
              setSelectedAbility('ALL');
            }}
          >
            <option value="ALL">All Agents ({agents.length})</option>
            {agents.map((a) => (
              <option key={a} value={a}>
                {formatLabel(a)}
              </option>
            ))}
          </select>

          <select
            className="select-input"
            value={selectedAbility}
            onChange={(e) => setSelectedAbility(e.target.value)}
          >
            <option value="ALL">All Abilities ({abilities.length})</option>
            {abilities.map((ab) => (
              <option key={ab} value={ab}>
                {formatLabel(ab)}
              </option>
            ))}
          </select>
        </div>

        <div className="toggle-group">
          <button
            className={`toggle-chip ${showMinimap ? 'active' : ''}`}
            onClick={() => setShowMinimap((v) => !v)}
          >
            <MapIcon size={13} /> Minimap
          </button>
          <button
            className={`toggle-chip ${showHeatmap ? 'active' : ''}`}
            onClick={() => setShowHeatmap((v) => !v)}
          >
            <Flame size={13} /> Heatmap <span className="tag-obs">OBS</span>
          </button>
          <button
            className={`toggle-chip ${showVectors ? 'active' : ''}`}
            onClick={() => setShowVectors((v) => !v)}
          >
            <Compass size={13} /> Cast + Aim <span className="tag-obs">OBS</span>
          </button>
          <button
            className={`toggle-chip ${showInferredRays ? 'active-amber' : ''}`}
            onClick={() => setShowInferredRays((v) => !v)}
          >
            <Target size={13} /> Projected Rays <span className="tag-inf">INF</span>
          </button>
          <button
            className={`toggle-chip ${onlyHighRate ? 'active' : ''}`}
            onClick={() => setOnlyHighRate((v) => !v)}
          >
            <Eye size={13} /> 5 Hz Only
          </button>
        </div>
      </div>

      <div className="utility-grid">
        <div className="card canvas-card">
          <div className="canvas-header">
            <div>
              <div className="card-title">Tactical Spatial Map</div>
              <div className="card-sub">
                Blue = Defense casts · Red = Attack casts · Dashed Amber = Inferred aim projection
              </div>
            </div>
            <span className="badge accent">
              n = {visibleCasts.length.toLocaleString()} casts
            </span>
          </div>

          <div className="canvas-wrap">
            <canvas ref={canvasRef} className="tactical-canvas" />
          </div>

          <div className="method-note">
            <Info size={14} />
            <span>
              <strong>Observed vs. Inferred:</strong> Dots and short arrows reflect exact
              GRID supplement caster coordinates and unit aim vectors projected onto the
              official map transform. Projected rays extend 11 m along the aim vector as a
              directional estimate only—GRID does not record final landing spots.
            </span>
          </div>
        </div>

        <div className="evidence-rail">
          <div className="card">
            <div className="card-title">
              <Layers size={14} style={{ verticalAlign: -2, marginRight: 6 }} />
              Sample Evidence
            </div>
            <div className="evidence-metrics">
              <div>
                <span className="em-label">Maps</span>
                <span className="em-val">{uniqueGames}</span>
              </div>
              <div>
                <span className="em-label">Casts (n)</span>
                <span className="em-val">{visibleCasts.length.toLocaleString()}</span>
              </div>
              <div>
                <span className="em-label">5 Hz Rate</span>
                <span className="em-val">{highRatePct}%</span>
              </div>
            </div>
          </div>

          <div className="card">
            <div className="card-title">Spatial Concentration (3×3 Sectors)</div>
            <div className="card-sub">Where this utility is cast from most frequently</div>
            <div className="sector-list">
              {sectorStats.map((s) => (
                <div key={s.zone} className="sector-row">
                  <div className="sector-meta">
                    <span>{s.zone}</span>
                    <strong>
                      {s.pct}% <small>({s.count})</small>
                    </strong>
                  </div>
                  <div className="sector-bar-track">
                    <div className="sector-bar-fill" style={{ width: `${s.pct}%` }} />
                  </div>
                </div>
              ))}
              {sectorStats.length === 0 && (
                <div className="card-sub">No casts match the current filter.</div>
              )}
            </div>
          </div>

          <div className="card">
            <div className="card-title">Top Caster · Ability Pairings</div>
            <div className="card-sub">Highest-frequency utility patterns on {formatLabel(activeMap)}</div>
            <table className="data-table">
              <thead>
                <tr>
                  <th>Player</th>
                  <th>Agent</th>
                  <th>Ability</th>
                  <th>Casts</th>
                </tr>
              </thead>
              <tbody>
                {topCombos.map((row) => (
                  <tr key={`${row.player}-${row.ability}`}>
                    <td><strong>{row.player}</strong></td>
                    <td><span className="badge">{formatLabel(row.agent)}</span></td>
                    <td>{formatLabel(row.ability)}</td>
                    <td><strong>{row.count}</strong></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
