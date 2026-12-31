import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Crosshair,
  Map as MapIcon,
  Maximize2,
  Shield,
  Swords,
  TrendingUp,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { MapBounds, OperatorRound, RoundTotal } from '../types/scope';
import {
  drawSitePin,
  fetchValorantMaps,
  loadMapImage,
  makeProjector,
  type ValorantMapMeta,
} from '../utils/valorantMaps';
import {
  fetchValorantAgents,
  getAgentIcon,
  type ValorantAgentAssets,
} from '../utils/valorantAssets';

interface OperatorProfilerProps {
  opRounds: OperatorRound[];
  roundTotals: RoundTotal[];
  mapBounds: Record<string, MapBounds>;
  selectedTeam: string;
  selectedMap: string;
  selectedSide: string;
  selectedPatch: string;
  onSelectMap: (map: string) => void;
}

const OP_CANVAS_SIZE = 600;
const MIN_ZOOM = 1;
const MAX_ZOOM = 4;

function clampPan(pan: number, zoom: number, size: number): number {
  if (zoom <= 1) return 0;
  return Math.min(0, Math.max(size * (1 - zoom), pan));
}

function formatLabel(slug: string): string {
  return slug
    .split('-')
    .map((w) => (w ? w[0].toUpperCase() + w.slice(1) : ''))
    .join(' ');
}

export default function OperatorProfiler({
  opRounds,
  roundTotals,
  mapBounds,
  selectedTeam,
  selectedMap,
  selectedSide,
  selectedPatch,
  onSelectMap,
}: OperatorProfilerProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [valMaps, setValMaps] = useState<Record<string, ValorantMapMeta>>({});
  const [valAgents, setValAgents] = useState<Record<string, ValorantAgentAssets>>({});
  const [mapImage, setMapImage] = useState<HTMLImageElement | null>(null);
  const [showMinimap, setShowMinimap] = useState<boolean>(true);
  const [colorMode, setColorMode] = useState<'side' | 'outcome'>('outcome');
  const [selectedPlayer, setSelectedPlayer] = useState<string>('ALL');

  const [view, setView] = useState({ zoom: 1, panX: 0, panY: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const dragStartRef = useRef<{ mx: number; my: number; panX: number; panY: number } | null>(null);

  useEffect(() => {
    fetchValorantMaps().then(setValMaps);
    fetchValorantAgents().then(setValAgents);
  }, []);

  const players = useMemo(
    () => Array.from(new Set(opRounds.map((o) => o.player))).sort(),
    [opRounds]
  );

  useEffect(() => {
    if (selectedPlayer !== 'ALL' && !players.includes(selectedPlayer)) {
      setSelectedPlayer('ALL');
    }
  }, [players, selectedPlayer]);

  const filteredOps = useMemo(() => {
    if (selectedPlayer === 'ALL') return opRounds;
    return opRounds.filter((o) => o.player === selectedPlayer);
  }, [opRounds, selectedPlayer]);

  const totalScopeRounds = useMemo(() => {
    return roundTotals
      .filter((r) => {
        if (selectedTeam !== 'ALL' && r.team !== selectedTeam) return false;
        if (selectedMap !== 'ALL' && r.map !== selectedMap) return false;
        if (selectedSide !== 'ALL' && r.side !== selectedSide) return false;
        return true;
      })
      .reduce((sum, r) => sum + r.rounds, 0);
  }, [roundTotals, selectedTeam, selectedMap, selectedSide]);

  const opPresencePct = useMemo(() => {
    if (selectedPatch !== 'ALL' || totalScopeRounds === 0) return null;
    const uniqueTeamOpRounds = new Set(
      filteredOps.map((o) => `${o.game_id}|${o.round}|${o.team}`)
    ).size;
    return Math.round((uniqueTeamOpRounds / totalScopeRounds) * 100);
  }, [filteredOps, totalScopeRounds, selectedPatch]);

  const overallWinRate = useMemo(() => {
    const decided = filteredOps.filter((o) => o.round_won !== null);
    if (decided.length === 0) return null;
    return Math.round(
      (decided.filter((o) => o.round_won).length / decided.length) * 100
    );
  }, [filteredOps]);

  const avgLoadout = useMemo(() => {
    if (filteredOps.length === 0) return 0;
    const sum = filteredOps.reduce((acc, o) => acc + (o.loadout_value || 0), 0);
    return Math.round(sum / filteredOps.length);
  }, [filteredOps]);

  const avgBankLeft = useMemo(() => {
    if (filteredOps.length === 0) return 0;
    const sum = filteredOps.reduce((acc, o) => acc + (o.money_left || 0), 0);
    return Math.round(sum / filteredOps.length);
  }, [filteredOps]);

  const sideStats = useMemo(() => {
    return (['defender', 'attacker'] as const).map((side) => {
      const subset = filteredOps.filter((o) => o.side === side);
      const decided = subset.filter((o) => o.round_won !== null);
      const wins = decided.filter((o) => o.round_won).length;
      return {
        side: side === 'defender' ? 'Defense' : 'Attack',
        rounds: subset.length,
        winRate: decided.length > 0 ? Math.round((wins / decided.length) * 100) : 0,
      };
    });
  }, [filteredOps]);

  const playerTable = useMemo(() => {
    const grouped = new Map<
      string,
      {
        player: string;
        team: string;
        agents: Map<string, number>;
        rounds: number;
        wins: number;
        decided: number;
        defRounds: number;
        atkRounds: number;
        loadoutSum: number;
      }
    >();

    for (const o of filteredOps) {
      const key = `${o.player}|${o.team}`;
      let entry = grouped.get(key);
      if (!entry) {
        entry = {
          player: o.player,
          team: o.team,
          agents: new Map(),
          rounds: 0,
          wins: 0,
          decided: 0,
          defRounds: 0,
          atkRounds: 0,
          loadoutSum: 0,
        };
        grouped.set(key, entry);
      }
      entry.rounds += 1;
      entry.agents.set(o.agent, (entry.agents.get(o.agent) ?? 0) + 1);
      if (o.round_won !== null) {
        entry.decided += 1;
        if (o.round_won) entry.wins += 1;
      }
      if (o.side === 'defender') entry.defRounds += 1;
      if (o.side === 'attacker') entry.atkRounds += 1;
      entry.loadoutSum += o.loadout_value || 0;
    }

    return Array.from(grouped.values())
      .map((e) => {
        const topAgent =
          Array.from(e.agents.entries()).sort((a, b) => b[1] - a[1])[0]?.[0] ??
          'unknown';
        return {
          player: e.player,
          team: e.team,
          topAgent,
          rounds: e.rounds,
          sharePct:
            filteredOps.length > 0
              ? Math.round((e.rounds / filteredOps.length) * 100)
              : 0,
          winRate: e.decided > 0 ? Math.round((e.wins / e.decided) * 100) : null,
          defRounds: e.defRounds,
          atkRounds: e.atkRounds,
          avgLoadout: Math.round(e.loadoutSum / e.rounds),
        };
      })
      .sort((a, b) => b.rounds - a.rounds);
  }, [filteredOps]);

  const mapCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const o of filteredOps) {
      if (mapBounds[o.map]) {
        counts.set(o.map, (counts.get(o.map) ?? 0) + 1);
      }
    }
    return Array.from(counts.entries()).sort((a, b) => b[1] - a[1]);
  }, [filteredOps, mapBounds]);

  const activeMap = useMemo(() => {
    if (selectedMap !== 'ALL' && mapBounds[selectedMap]) return selectedMap;
    return mapCounts[0]?.[0] ?? Object.keys(mapBounds)[0] ?? '';
  }, [selectedMap, mapBounds, mapCounts]);

  useEffect(() => {
    setView({ zoom: 1, panX: 0, panY: 0 });
  }, [activeMap]);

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

  const mapOps = useMemo(
    () =>
      filteredOps.filter(
        (o) => o.map === activeMap && o.x !== null && o.y !== null
      ),
    [filteredOps, activeMap]
  );

  const bounds = mapBounds[activeMap];

  const applyZoomAt = (nextZoomRaw: number, cx: number, cy: number) => {
    const nextZoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, nextZoomRaw));
    setView((prev) => {
      if (nextZoom <= 1) return { zoom: 1, panX: 0, panY: 0 };
      const wx = (cx - prev.panX) / prev.zoom;
      const wy = (cy - prev.panY) / prev.zoom;
      return {
        zoom: nextZoom,
        panX: clampPan(cx - wx * nextZoom, nextZoom, OP_CANVAS_SIZE),
        panY: clampPan(cy - wy * nextZoom, nextZoom, OP_CANVAS_SIZE),
      };
    });
  };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = canvas.getBoundingClientRect();
      const mx = ((e.clientX - rect.left) / rect.width) * OP_CANVAS_SIZE;
      const my = ((e.clientY - rect.top) / rect.height) * OP_CANVAS_SIZE;
      const factor = e.deltaY < 0 ? 1.2 : 1 / 1.2;
      setView((prev) => {
        const nextZoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, prev.zoom * factor));
        if (nextZoom <= 1) return { zoom: 1, panX: 0, panY: 0 };
        const wx = (mx - prev.panX) / prev.zoom;
        const wy = (my - prev.panY) / prev.zoom;
        return {
          zoom: nextZoom,
          panX: clampPan(mx - wx * nextZoom, nextZoom, OP_CANVAS_SIZE),
          panY: clampPan(my - wy * nextZoom, nextZoom, OP_CANVAS_SIZE),
        };
      });
    };
    canvas.addEventListener('wheel', onWheel, { passive: false });
    return () => canvas.removeEventListener('wheel', onWheel);
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !bounds) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const size = OP_CANVAS_SIZE;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = size * dpr;
    canvas.height = size * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    ctx.fillStyle = '#0a0d12';
    ctx.fillRect(0, 0, size, size);

    const useMinimap = Boolean(showMinimap && activeMapMeta && mapImage);
    const proj = makeProjector(size, useMinimap ? activeMapMeta : null, bounds);

    const toScreen = (x: number, y: number) => {
      const p = proj.toCanvas(x, y);
      return {
        sx: p.px * view.zoom + view.panX,
        sy: p.py * view.zoom + view.panY,
      };
    };

    ctx.save();
    ctx.translate(view.panX, view.panY);
    ctx.scale(view.zoom, view.zoom);

    if (proj.mode === 'minimap' && mapImage && activeMapMeta) {
      ctx.save();
      ctx.globalAlpha = 0.78;
      ctx.drawImage(mapImage, proj.pad, proj.pad, proj.drawSize, proj.drawSize);
      ctx.restore();
    } else if (proj.mode === 'bounds') {
      ctx.strokeStyle = 'rgba(57, 152, 255, 0.24)';
      ctx.lineWidth = 1 / view.zoom;
      ctx.strokeRect(proj.ox, size - proj.oy - proj.drawH, proj.drawW, proj.drawH);
    }
    ctx.restore();

    for (const o of mapOps) {
      if (o.x === null || o.y === null) continue;
      const { sx, sy } = toScreen(o.x, o.y);
      if (sx < -24 || sx > size + 24 || sy < -24 || sy > size + 24) continue;

      let color = '#3998ff';
      if (colorMode === 'outcome') {
        color =
          o.round_won === true
            ? '#2dd4a4'
            : o.round_won === false
              ? '#f25f6b'
              : '#8b95a7';
      } else {
        color = o.side === 'attacker' ? '#f25f6b' : '#3998ff';
      }

      const grad = ctx.createRadialGradient(sx, sy, 0, sx, sy, 18);
      grad.addColorStop(0, `${color}66`);
      grad.addColorStop(1, `${color}00`);
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(sx, sy, 18, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = color;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(sx, sy, 5, 0, Math.PI * 2);
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(sx - 8, sy);
      ctx.lineTo(sx + 8, sy);
      ctx.moveTo(sx, sy - 8);
      ctx.lineTo(sx, sy + 8);
      ctx.stroke();
    }

    if (proj.mode === 'minimap' && activeMapMeta) {
      const siteCallouts = activeMapMeta.callouts.filter(
        (c) =>
          c.regionName.toLowerCase() === 'site' &&
          ['A', 'B', 'C'].includes(c.superRegionName)
      );
      for (const s of siteCallouts) {
        const { sx, sy } = toScreen(s.location.x, s.location.y);
        if (sx < -24 || sx > size + 24 || sy < -24 || sy > size + 24) continue;
        drawSitePin(ctx, sx, sy, s.superRegionName);
      }
    }

    ctx.fillStyle = 'rgba(10, 13, 18, 0.86)';
    ctx.fillRect(0, size - 28, size, 28);
    ctx.fillStyle = '#8a94a8';
    ctx.font = '600 10.5px "JetBrains Mono", monospace';
    ctx.textAlign = 'left';
    const hint =
      view.zoom > 1
        ? `ZOOM ${Math.round(view.zoom * 100)}% · DRAG TO PAN`
        : `FREEZE-TIME END POSITIONS (n = ${mapOps.length}) · SCROLL TO ZOOM`;
    ctx.fillText(`${activeMap.toUpperCase()}  ·  ${hint}`, 14, size - 10);
  }, [bounds, mapOps, colorMode, activeMap, showMinimap, activeMapMeta, mapImage, view]);

  const handleMouseDown = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (view.zoom <= 1) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const mx = ((e.clientX - rect.left) / rect.width) * OP_CANVAS_SIZE;
    const my = ((e.clientY - rect.top) / rect.height) * OP_CANVAS_SIZE;
    dragStartRef.current = { mx, my, panX: view.panX, panY: view.panY };
    setIsDragging(true);
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const start = dragStartRef.current;
    if (!start || !canvasRef.current) return;
    const rect = canvasRef.current.getBoundingClientRect();
    const mx = ((e.clientX - rect.left) / rect.width) * OP_CANVAS_SIZE;
    const my = ((e.clientY - rect.top) / rect.height) * OP_CANVAS_SIZE;
    const nextPanX = start.panX + (mx - start.mx);
    const nextPanY = start.panY + (my - start.my);
    setView((prev) => ({
      ...prev,
      panX: clampPan(nextPanX, prev.zoom, OP_CANVAS_SIZE),
      panY: clampPan(nextPanY, prev.zoom, OP_CANVAS_SIZE),
    }));
  };

  const handleMouseUpOrLeave = () => {
    dragStartRef.current = null;
    setIsDragging(false);
  };

  const primaryAwper = playerTable[0];

  return (
    <div className="utility-layout">
      <div
        className="map-banner-header"
        style={
          activeMapMeta?.listViewIcon
            ? { backgroundImage: `url(${activeMapMeta.listViewIcon})` }
            : undefined
        }
      >
        <div className="map-banner-inner page-header">
          <h1>
            Operator Profiler —{' '}
            {selectedTeam === 'ALL' ? 'All Teams' : selectedTeam}
          </h1>
          <p>
            Tracks every round an Operator is equipped at freeze-time end, including
            side tendencies, economy thresholds, player share, and starting positions.
          </p>
        </div>
      </div>

      <section className="kpi-grid">
        <div className="card">
          <div className="kpi-label">Operator Rounds</div>
          <div className="kpi-value">{filteredOps.length}</div>
          <div className="kpi-sub">
            {opPresencePct !== null
              ? `${opPresencePct}% of ${totalScopeRounds} total rounds`
              : 'Observed at freeze-time end'}
          </div>
        </div>

        <div className="card">
          <div className="kpi-label">Op Round Win Rate</div>
          <div className="kpi-value">
            {overallWinRate !== null ? `${overallWinRate}%` : '—'}
          </div>
          <div className="kpi-sub">
            Def: {sideStats[0].winRate}% ({sideStats[0].rounds}) · Atk:{' '}
            {sideStats[1].winRate}% ({sideStats[1].rounds})
          </div>
        </div>

        <div className="card">
          <div className="kpi-label">Primary Op Player</div>
          <div className="kpi-value ability-cell" style={{ fontSize: 22 }}>
            {primaryAwper && getAgentIcon(valAgents, primaryAwper.topAgent) && (
              <img
                src={getAgentIcon(valAgents, primaryAwper.topAgent)!}
                alt={primaryAwper.topAgent}
                className="agent-avatar"
                style={{ width: 28, height: 28 }}
              />
            )}
            <span>{primaryAwper ? primaryAwper.player : '—'}</span>
          </div>
          <div className="kpi-sub">
            {primaryAwper
              ? `${primaryAwper.sharePct}% share · ${formatLabel(primaryAwper.topAgent)} (${primaryAwper.rounds} rds)`
              : 'No Operator rounds in filter'}
          </div>
        </div>

        <div className="card">
          <div className="kpi-label">Avg Op Loadout Value</div>
          <div className="kpi-value">
            {avgLoadout > 0 ? `${avgLoadout.toLocaleString()}` : '—'}
          </div>
          <div className="kpi-sub">
            Avg bank left after buy: {avgBankLeft.toLocaleString()} credits
          </div>
        </div>
      </section>

      <div className="subfilter-bar card">
        <div className="filter-group">
          <select
            className="select-input"
            value={activeMap}
            onChange={(e) => onSelectMap(e.target.value)}
          >
            {mapCounts.map(([m, count]) => (
              <option key={m} value={m}>
                {formatLabel(m)} ({count} Op rds)
              </option>
            ))}
          </select>

          <select
            className="select-input"
            value={selectedPlayer}
            onChange={(e) => setSelectedPlayer(e.target.value)}
          >
            <option value="ALL">All Op Players ({players.length})</option>
            {players.map((p) => (
              <option key={p} value={p}>
                {p}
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
            className={`toggle-chip ${colorMode === 'outcome' ? 'active' : ''}`}
            onClick={() => setColorMode('outcome')}
          >
            <TrendingUp size={13} /> Color by Win / Loss
          </button>
          <button
            className={`toggle-chip ${colorMode === 'side' ? 'active' : ''}`}
            onClick={() => setColorMode('side')}
          >
            <Shield size={13} /> Color by Attack / Defense
          </button>
        </div>
      </div>

      <div className="utility-grid">
        <div className="card canvas-card">
          <div className="canvas-header">
            <div>
              <div className="card-title">
                <Crosshair size={14} style={{ verticalAlign: -2, marginRight: 6 }} />
                Operator Starting Positions — {activeMap ? formatLabel(activeMap) : '—'}
              </div>
              <div className="card-sub">
                {colorMode === 'outcome'
                  ? 'Green = Round Won · Red = Round Lost (observed at barrier drop)'
                  : 'Blue = Defense Op · Red = Attack Op (observed at barrier drop)'}
              </div>
            </div>
            <span className="badge accent">n = {mapOps.length} Op rds</span>
          </div>

          <div className="canvas-wrap" style={{ position: 'relative' }}>
            <canvas
              ref={canvasRef}
              className="tactical-canvas"
              style={{
                cursor: view.zoom > 1 ? (isDragging ? 'grabbing' : 'grab') : 'default',
              }}
              onMouseDown={handleMouseDown}
              onMouseMove={handleMouseMove}
              onMouseUp={handleMouseUpOrLeave}
              onMouseLeave={handleMouseUpOrLeave}
            />

            <div className="zoom-controls">
              <button
                className="zoom-btn"
                title="Zoom In"
                onClick={() =>
                  applyZoomAt(view.zoom * 1.35, OP_CANVAS_SIZE / 2, OP_CANVAS_SIZE / 2)
                }
                disabled={view.zoom >= MAX_ZOOM}
              >
                <ZoomIn size={14} />
              </button>
              <span className="zoom-readout">{Math.round(view.zoom * 100)}%</span>
              <button
                className="zoom-btn"
                title="Zoom Out"
                onClick={() =>
                  applyZoomAt(view.zoom / 1.35, OP_CANVAS_SIZE / 2, OP_CANVAS_SIZE / 2)
                }
                disabled={view.zoom <= MIN_ZOOM}
              >
                <ZoomOut size={14} />
              </button>
              {view.zoom > 1 && (
                <button
                  className="zoom-btn"
                  title="Reset View"
                  onClick={() => setView({ zoom: 1, panX: 0, panY: 0 })}
                >
                  <Maximize2 size={13} />
                </button>
              )}
            </div>
          </div>
        </div>

        <div className="evidence-rail">
          <div className="card">
            <div className="card-title">
              <Swords size={14} style={{ verticalAlign: -2, marginRight: 6 }} />
              Operator Volume by Side
            </div>
            <div className="card-sub">
              Defense vs. Attack Operator rounds across current filter
            </div>
            <div style={{ width: '100%', height: 170 }}>
              <ResponsiveContainer>
                <BarChart data={sideStats} margin={{ top: 8, right: 16, left: 0, bottom: 4 }}>
                  <XAxis dataKey="side" stroke="#eef2f8" fontSize={12} />
                  <YAxis stroke="#8b95a7" fontSize={11} allowDecimals={false} />
                  <Tooltip
                    contentStyle={{
                      background: '#161a22',
                      border: '1px solid #252c3a',
                      borderRadius: 8,
                      color: '#eef2f8',
                    }}
                  />
                  <Bar dataKey="rounds" radius={[6, 6, 0, 0]} barSize={46}>
                    <Cell fill="#3998ff" />
                    <Cell fill="#f25f6b" />
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="card">
            <div className="card-title">Operator Player Breakdown</div>
            <div className="card-sub">
              Sorted by Operator rounds equipped (n = {filteredOps.length})
            </div>
            <table className="data-table">
              <thead>
                <tr>
                  <th>Player</th>
                  <th>Agent</th>
                  <th>Rds</th>
                  <th>Def / Atk</th>
                  <th>Win %</th>
                </tr>
              </thead>
              <tbody>
                {playerTable.slice(0, 8).map((row) => {
                  const agentImg = getAgentIcon(valAgents, row.topAgent);
                  return (
                    <tr key={`${row.player}-${row.team}`}>
                      <td>
                        <strong>{row.player}</strong>
                      </td>
                      <td>
                        <span className="agent-pill">
                          {agentImg && (
                            <img src={agentImg} alt={row.topAgent} className="agent-avatar" />
                          )}
                          {formatLabel(row.topAgent)}
                        </span>
                      </td>
                      <td>
                        <strong>{row.rounds}</strong>{' '}
                        <small style={{ color: '#8b95a7' }}>({row.sharePct}%)</small>
                      </td>
                      <td>
                        {row.defRounds} / {row.atkRounds}
                      </td>
                      <td>
                        <strong
                          style={{
                            color:
                              row.winRate !== null && row.winRate >= 55
                                ? '#2dd4a4'
                                : '#eef2f8',
                          }}
                        >
                          {row.winRate !== null ? `${row.winRate}%` : '—'}
                        </strong>
                      </td>
                    </tr>
                  );
                })}
                {playerTable.length === 0 && (
                  <tr>
                    <td colSpan={5} style={{ color: '#8b95a7' }}>
                      No Operator rounds match this filter.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
