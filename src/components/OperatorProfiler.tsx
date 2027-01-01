import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Crosshair,
  Map as MapIcon,
  Maximize2,
  RotateCcw,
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
  type ValorantMapCallout,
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

interface OpCluster {
  sx: number;
  sy: number;
  count: number;
  wins: number;
  decided: number;
  agent: string;
  side: string;
  sample: OperatorRound;
}

interface HoveredOp {
  op: OperatorRound;
  count: number;
  wins: number;
  decided: number;
  callout: string;
  xPct: number;
  yPct: number;
}

const OP_CANVAS_SIZE = 600;
const MIN_ZOOM = 1;
const MAX_ZOOM = 8;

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
  if (callouts.length === 0) return 'Starting Position';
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

function buildOpClusters(
  ops: OperatorRound[],
  toScreen: (x: number, y: number) => { sx: number; sy: number },
  mergeRadius: number
): OpCluster[] {
  const rSq = mergeRadius * mergeRadius;
  const raw: Array<{
    sumX: number;
    sumY: number;
    count: number;
    wins: number;
    decided: number;
    agent: string;
    side: string;
    sample: OperatorRound;
  }> = [];

  for (const o of ops) {
    if (o.x === null || o.y === null) continue;
    const { sx, sy } = toScreen(o.x, o.y);
    if (sx < -32 || sx > OP_CANVAS_SIZE + 32 || sy < -32 || sy > OP_CANVAS_SIZE + 32) {
      continue;
    }

    let matched = false;
    for (let i = 0; i < raw.length; i++) {
      const g = raw[i];
      if (g.agent !== o.agent || g.side !== o.side) continue;
      const cx = g.sumX / g.count;
      const cy = g.sumY / g.count;
      if ((cx - sx) ** 2 + (cy - sy) ** 2 <= rSq) {
        g.sumX += sx;
        g.sumY += sy;
        g.count += 1;
        if (o.round_won !== null) {
          g.decided += 1;
          if (o.round_won) g.wins += 1;
        }
        matched = true;
        break;
      }
    }

    if (!matched) {
      raw.push({
        sumX: sx,
        sumY: sy,
        count: 1,
        wins: o.round_won === true ? 1 : 0,
        decided: o.round_won !== null ? 1 : 0,
        agent: o.agent,
        side: o.side,
        sample: o,
      });
    }
  }

  return raw
    .map((g) => ({
      sx: g.sumX / g.count,
      sy: g.sumY / g.count,
      count: g.count,
      wins: g.wins,
      decided: g.decided,
      agent: g.agent,
      side: g.side,
      sample: g.sample,
    }))
    .sort((a, b) => a.count - b.count);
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
  const clustersRef = useRef<OpCluster[]>([]);

  const [valMaps, setValMaps] = useState<Record<string, ValorantMapMeta>>({});
  const [valAgents, setValAgents] = useState<Record<string, ValorantAgentAssets>>({});
  const [mapImage, setMapImage] = useState<HTMLImageElement | null>(null);
  const [agentImageMap, setAgentImageMap] = useState<Record<string, HTMLImageElement>>({});

  const [showMinimap, setShowMinimap] = useState<boolean>(true);
  const [colorMode, setColorMode] = useState<'side' | 'outcome'>('outcome');
  const [selectedPlayer, setSelectedPlayer] = useState<string>('ALL');
  const [selectedRound, setSelectedRound] = useState<string>('ALL');

  const [view, setView] = useState({ zoom: 1, panX: 0, panY: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const [hovered, setHovered] = useState<HoveredOp | null>(null);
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

  const availableRounds = useMemo(
    () => Array.from(new Set(opRounds.map((o) => o.round))).sort((a, b) => a - b),
    [opRounds]
  );

  const filteredOps = useMemo(() => {
    return opRounds.filter((o) => {
      if (selectedPlayer !== 'ALL' && o.player !== selectedPlayer) return false;
      if (selectedRound === 'EARLY' && ![2, 3, 14, 15].includes(o.round)) return false;
      if (
        selectedRound === 'GUN' &&
        !((o.round >= 4 && o.round <= 12) || (o.round >= 16 && o.round <= 24))
      ) {
        return false;
      }
      if (selectedRound === 'OT' && o.round < 25) return false;
      if (selectedRound.startsWith('NUM:') && o.round !== Number(selectedRound.slice(4))) {
        return false;
      }
      return true;
    });
  }, [opRounds, selectedPlayer, selectedRound]);

  const stepRound = (dir: -1 | 1) => {
    if (availableRounds.length === 0) return;
    if (!selectedRound.startsWith('NUM:')) {
      const target = dir > 0 ? availableRounds[0] : availableRounds[availableRounds.length - 1];
      setSelectedRound(`NUM:${target}`);
      return;
    }
    const cur = Number(selectedRound.slice(4));
    const idx = availableRounds.indexOf(cur);
    const nextIdx = idx + dir;
    if (nextIdx < 0 || nextIdx >= availableRounds.length) {
      setSelectedRound('ALL');
    } else {
      setSelectedRound(`NUM:${availableRounds[nextIdx]}`);
    }
  };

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
    if (selectedPatch !== 'ALL' || selectedRound !== 'ALL' || totalScopeRounds === 0) return null;
    const uniqueTeamOpRounds = new Set(
      filteredOps.map((o) => `${o.game_id}|${o.round}|${o.team}`)
    ).size;
    return Math.round((uniqueTeamOpRounds / totalScopeRounds) * 100);
  }, [filteredOps, totalScopeRounds, selectedPatch, selectedRound]);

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

  // Preload official Agent portrait images for map pins
  useEffect(() => {
    if (Object.keys(valAgents).length === 0 || mapOps.length === 0) return;
    let cancelled = false;
    const uniqueAgents = Array.from(new Set(mapOps.map((o) => o.agent)));

    Promise.all(
      uniqueAgents.map(async (ag) => {
        const url = getAgentIcon(valAgents, ag);
        if (!url) return [ag, null] as const;
        const img = await loadMapImage(url);
        return [ag, img] as const;
      })
    ).then((entries) => {
      if (cancelled) return;
      const loaded: Record<string, HTMLImageElement> = {};
      for (const [ag, img] of entries) {
        if (img) loaded[ag] = img;
      }
      setAgentImageMap((prev) => ({ ...prev, ...loaded }));
    });

    return () => {
      cancelled = true;
    };
  }, [mapOps, valAgents]);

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
      const factor = e.deltaY < 0 ? 1.25 : 1 / 1.25;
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
      ctx.globalAlpha = 0.82;
      const inset = Math.round(size * 0.04);
      const innerSize = size - inset * 2;
      const scale = Math.min(innerSize / proj.drawSize, (innerSize - 14) / proj.drawSize);
      const drawW = proj.drawSize * scale;
      const drawH = proj.drawSize * scale;
      const dx = (size - drawW) / 2;
      const dy = inset + (innerSize - 14 - drawH) / 2;
      ctx.drawImage(mapImage, dx, dy, drawW, drawH);
      ctx.restore();
    } else if (proj.mode === 'bounds') {
      ctx.strokeStyle = 'rgba(57, 152, 255, 0.24)';
      ctx.lineWidth = 1 / view.zoom;
      ctx.strokeRect(proj.ox, size - proj.oy - proj.drawH, proj.drawW, proj.drawH);
    }
    ctx.restore();

    // Cluster Operator starting positions cleanly & split on zoom
    const mergeRadius = view.zoom >= 4.5 ? 8 : view.zoom >= 2.8 ? 14 : view.zoom >= 1.8 ? 20 : 26;
    const clusters = buildOpClusters(mapOps, toScreen, mergeRadius);
    clustersRef.current = clusters;

    for (const cl of clusters) {
      const badgeR = cl.count >= 5 ? 14 : cl.count >= 2 ? 12.5 : 11;
      cl.sx = Math.min(size - badgeR - 6, Math.max(badgeR + 6, cl.sx));
      cl.sy = Math.min(size - badgeR - 6, Math.max(badgeR + 6, cl.sy));
      let ringColor = '#3998ff';
      if (colorMode === 'outcome') {
        if (cl.decided === 0) {
          ringColor = '#8a94a8';
        } else {
          const wr = cl.wins / cl.decided;
          ringColor = wr >= 0.5 ? '#2dd4a4' : '#ff4655';
        }
      } else {
        ringColor = cl.side === 'attacker' ? '#ff4655' : '#3998ff';
      }


      ctx.save();
      ctx.shadowColor = 'rgba(0, 0, 0, 0.65)';
      ctx.shadowBlur = 8;
      ctx.fillStyle = '#0f131c';
      ctx.beginPath();
      ctx.arc(cl.sx, cl.sy, badgeR, 0, Math.PI * 2);
      ctx.fill();
      ctx.shadowColor = 'transparent';

      // Clip & draw Agent portrait inside circular badge
      const agImg = agentImageMap[cl.agent];
      if (agImg) {
        ctx.save();
        ctx.beginPath();
        ctx.arc(cl.sx, cl.sy, badgeR - 1.5, 0, Math.PI * 2);
        ctx.clip();
        ctx.drawImage(
          agImg,
          cl.sx - badgeR + 1.5,
          cl.sy - badgeR + 1.5,
          (badgeR - 1.5) * 2,
          (badgeR - 1.5) * 2
        );
        ctx.restore();
      } else {
        ctx.fillStyle = '#eef2f8';
        ctx.font = '700 9px "Space Grotesk", sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(cl.agent.slice(0, 2).toUpperCase(), cl.sx, cl.sy + 0.5);
      }

      // Colored tactical ring (Win/Loss or Side)
      ctx.strokeStyle = ringColor;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.arc(cl.sx, cl.sy, badgeR, 0, Math.PI * 2);
      ctx.stroke();

      // Count pill when multiple Op rounds stack at this spot
      if (cl.count > 1) {
        const countTxt = String(cl.count);
        ctx.font = '700 8.5px "JetBrains Mono", monospace';
        const tw = ctx.measureText(countTxt).width;
        const pw = Math.max(14, tw + 6);
        const ph = 13;
        const px = cl.sx + badgeR * 0.42;
        const py = cl.sy + badgeR * 0.36;

        ctx.fillStyle = ringColor;
        ctx.beginPath();
        ctx.roundRect(px, py, pw, ph, 6);
        ctx.fill();
        ctx.strokeStyle = '#0a0d12';
        ctx.lineWidth = 1.2;
        ctx.stroke();

        ctx.fillStyle = '#0a0d12';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(countTxt, px + pw / 2, py + ph / 2 + 0.5);
      }
      ctx.restore();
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
        ? `ZOOM ${Math.round(view.zoom * 100)}% · DRAG TO PAN · HOVER ANY ICON`
        : `FREEZE-TIME END POSITIONS (n = ${mapOps.length}) · SCROLL TO ZOOM · HOVER TO INSPECT`;
    ctx.fillText(`${activeMap.toUpperCase()}  ·  ${hint}`, 14, size - 10);
  }, [
    bounds,
    mapOps,
    colorMode,
    activeMap,
    showMinimap,
    activeMapMeta,
    mapImage,
    agentImageMap,
    view,
  ]);

  const handleMouseDown = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (view.zoom <= 1) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const mx = ((e.clientX - rect.left) / rect.width) * OP_CANVAS_SIZE;
    const my = ((e.clientY - rect.top) / rect.height) * OP_CANVAS_SIZE;
    dragStartRef.current = { mx, my, panX: view.panX, panY: view.panY };
    setIsDragging(true);
    setHovered(null);
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const mx = ((e.clientX - rect.left) / rect.width) * OP_CANVAS_SIZE;
    const my = ((e.clientY - rect.top) / rect.height) * OP_CANVAS_SIZE;

    const start = dragStartRef.current;
    if (start) {
      const nextPanX = start.panX + (mx - start.mx);
      const nextPanY = start.panY + (my - start.my);
      setView((prev) => ({
        ...prev,
        panX: clampPan(nextPanX, prev.zoom, OP_CANVAS_SIZE),
        panY: clampPan(nextPanY, prev.zoom, OP_CANVAS_SIZE),
      }));
      return;
    }

    const clusters = clustersRef.current;
    if (clusters.length === 0) return;

    let closest: OpCluster | null = null;
    let bestDistSq = 18 * 18;
    for (let i = clusters.length - 1; i >= 0; i--) {
      const cl = clusters[i];
      const dSq = (cl.sx - mx) ** 2 + (cl.sy - my) ** 2;
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        closest = cl;
      }
    }

    if (closest && closest.sample.x !== null && closest.sample.y !== null) {
      setHovered({
        op: closest.sample,
        count: closest.count,
        wins: closest.wins,
        decided: closest.decided,
        callout: getNearestCallout(
          closest.sample.x,
          closest.sample.y,
          activeMapMeta?.callouts ?? []
        ),
        xPct: Math.min(76, Math.max(6, (mx / OP_CANVAS_SIZE) * 100)),
        yPct: Math.min(82, Math.max(8, (my / OP_CANVAS_SIZE) * 100)),
      });
    } else {
      setHovered(null);
    }
  };

  const handleMouseUpOrLeave = () => {
    dragStartRef.current = null;
    setIsDragging(false);
  };

  const primaryAwper = playerTable[0];
  const isFiltered = selectedPlayer !== 'ALL' || selectedRound !== 'ALL';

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

          <div className="round-stepper">
            <button
              type="button"
              className="stepper-btn"
              onClick={() => stepRound(-1)}
              title="Previous Round"
            >
              <ChevronLeft size={14} />
            </button>
            <select
              className="select-input"
              value={selectedRound}
              onChange={(e) => setSelectedRound(e.target.value)}
            >
              <option value="ALL">All Rounds ({availableRounds.length})</option>
              <optgroup label="Round Phases">
                <option value="EARLY">Early / Bonus (Rd 2–3, 14–15)</option>
                <option value="GUN">Gun Rounds (Rd 4–12, 16–24)</option>
                <option value="OT">Overtime (Rd 25+)</option>
              </optgroup>
              <optgroup label="Specific Round">
                {availableRounds.map((r) => (
                  <option key={r} value={`NUM:${r}`}>
                    Round {r}
                  </option>
                ))}
              </optgroup>
            </select>
            <button
              type="button"
              className="stepper-btn"
              onClick={() => stepRound(1)}
              title="Next Round"
            >
              <ChevronRight size={14} />
            </button>
          </div>

          {isFiltered && (
            <button
              className="toggle-chip"
              onClick={() => {
                setSelectedPlayer('ALL');
                setSelectedRound('ALL');
              }}
            >
              <RotateCcw size={12} /> Show All
            </button>
          )}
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
            <TrendingUp size={13} /> Ring: Win / Loss
          </button>
          <button
            className={`toggle-chip ${colorMode === 'side' ? 'active' : ''}`}
            onClick={() => setColorMode('side')}
          >
            <Shield size={13} /> Ring: Atk / Def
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
                  ? 'Green ring = ≥50% Win · Red ring = Loss (barrier drop)'
                  : 'Blue ring = Defense Op · Red ring = Attack Op (barrier drop)'}
              </div>
            </div>
            <span className="badge accent">n = {mapOps.length} Op rds</span>
          </div>

          <div className="canvas-wrap" style={{ position: 'relative' }}>
            <canvas
              ref={canvasRef}
              className="tactical-canvas"
              style={{
                cursor: view.zoom > 1 ? (isDragging ? 'grabbing' : 'grab') : 'crosshair',
              }}
              onMouseDown={handleMouseDown}
              onMouseMove={handleMouseMove}
              onMouseUp={handleMouseUpOrLeave}
              onMouseLeave={() => {
                handleMouseUpOrLeave();
                setHovered(null);
              }}
            />

            <div className="zoom-controls">
              <button
                className="zoom-btn"
                title="Zoom In"
                onClick={() =>
                  applyZoomAt(view.zoom * 1.45, OP_CANVAS_SIZE / 2, OP_CANVAS_SIZE / 2)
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
                  applyZoomAt(view.zoom / 1.45, OP_CANVAS_SIZE / 2, OP_CANVAS_SIZE / 2)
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

            {hovered && !isDragging && (
              <div
                className="canvas-tooltip"
                style={{ left: `${hovered.xPct}%`, top: `${hovered.yPct}%` }}
              >
                <div className="ct-head">
                  <span className="ability-cell" style={{ gap: 6 }}>
                    {getAgentIcon(valAgents, hovered.op.agent) && (
                      <img
                        src={getAgentIcon(valAgents, hovered.op.agent)!}
                        alt={hovered.op.agent}
                        className="agent-avatar"
                      />
                    )}
                    <strong>{hovered.op.player}</strong>
                  </span>
                  <span>{formatLabel(hovered.op.agent)}</span>
                </div>
                <div className="ct-ability" style={{ marginTop: 5 }}>
                  {hovered.count > 1
                    ? `${hovered.count} Op Rounds · ${
                        hovered.decided > 0
                          ? `${Math.round((hovered.wins / hovered.decided) * 100)}% Win`
                          : '—'
                      }`
                    : `Operator · ${
                        hovered.op.round_won === true
                          ? 'Won'
                          : hovered.op.round_won === false
                            ? 'Lost'
                            : '—'
                      } · ${hovered.op.loadout_value.toLocaleString()} cr`}
                </div>
                <div className="ct-meta">
                  {hovered.callout} · {hovered.op.side === 'defender' ? 'Defense' : 'Attack'}
                  {hovered.count === 1 ? ` · Rd ${hovered.op.round}` : ''}
                </div>
              </div>
            )}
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
                   itemStyle={{ color: '#ffffff' }} labelStyle={{ color: '#ffffff' }}/>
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
