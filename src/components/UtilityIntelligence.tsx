import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Compass,
  Eye,
  Flame,
  Info,
  Layers,
  Map as MapIcon,
  MapPin,
  Maximize2,
  RotateCcw,
  Target,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { AbilityCast, MapBounds } from '../types/scope';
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
  getAbilityIcon,
  getAgentIcon,
  type ValorantAgentAssets,
} from '../utils/valorantAssets';

interface UtilityIntelligenceProps {
  casts: AbilityCast[];
  mapBounds: Record<string, MapBounds>;
  selectedTeam: string;
  selectedMap: string;
  onSelectMap: (map: string) => void;
}

interface HoveredCast {
  cast: AbilityCast;
  callout: string;
  xPct: number;
  yPct: number;
}

interface ViewTransform {
  zoom: number;
  panX: number;
  panY: number;
}

const CANVAS_SIZE = 640;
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
  callouts: ValorantMapCallout[],
  bounds: MapBounds | undefined
): string {
  if (callouts.length > 0) {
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
  if (!bounds) return 'Map Zone';
  const SECTOR_NAMES = [
    ['North-West', 'North-Mid', 'North-East'],
    ['West', 'Center', 'East'],
    ['South-West', 'South-Mid', 'South-East'],
  ];
  const width = Math.max(1, bounds.max.x - bounds.min.x);
  const height = Math.max(1, bounds.max.y - bounds.min.y);
  const nx = Math.min(0.999, Math.max(0, (x - bounds.min.x) / width));
  const ny = Math.min(0.999, Math.max(0, (y - bounds.min.y) / height));
  return SECTOR_NAMES[2 - Math.floor(ny * 3)][Math.floor(nx * 3)];
}

export default function UtilityIntelligence({
  casts,
  mapBounds,
  selectedTeam,
  selectedMap,
  onSelectMap,
}: UtilityIntelligenceProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const [valMaps, setValMaps] = useState<Record<string, ValorantMapMeta>>({});
  const [valAgents, setValAgents] = useState<Record<string, ValorantAgentAssets>>({});
  const [mapImage, setMapImage] = useState<HTMLImageElement | null>(null);
  const [activeAbilityImg, setActiveAbilityImg] = useState<HTMLImageElement | null>(null);

  const [selectedPlayer, setSelectedPlayer] = useState<string>('ALL');
  const [selectedAgent, setSelectedAgent] = useState<string>('ALL');
  const [selectedAbility, setSelectedAbility] = useState<string>('ALL');
  const [onlyHighRate, setOnlyHighRate] = useState<boolean>(false);

  const [showMinimap, setShowMinimap] = useState<boolean>(true);
  const [showHeatmap, setShowHeatmap] = useState<boolean>(true);
  const [showVectors, setShowVectors] = useState<boolean>(true);
  const [showHotspots, setShowHotspots] = useState<boolean>(true);
  const [showInferredRays, setShowInferredRays] = useState<boolean>(false);

  const [view, setView] = useState<ViewTransform>({ zoom: 1, panX: 0, panY: 0 });
  const [isDragging, setIsDragging] = useState<boolean>(false);
  const dragStartRef = useRef<{ mx: number; my: number; panX: number; panY: number } | null>(null);

  const [hovered, setHovered] = useState<HoveredCast | null>(null);
  const autoFocusedKeyRef = useRef<string>('');

  useEffect(() => {
    fetchValorantMaps().then(setValMaps);
    fetchValorantAgents().then(setValAgents);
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

  useEffect(() => {
    setView({ zoom: 1, panX: 0, panY: 0 });
  }, [activeMap]);

  const activeMapMeta = valMaps[activeMap.toLowerCase()] ?? null;
  const bounds = mapBounds[activeMap];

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

  // Load the selected ability's official icon for on-map hotspot badges
  const activeAbilityIconUrl = useMemo(() => {
    if (selectedAgent === 'ALL' || selectedAbility === 'ALL') return null;
    return getAbilityIcon(valAgents, selectedAgent, selectedAbility);
  }, [valAgents, selectedAgent, selectedAbility]);

  useEffect(() => {
    let cancelled = false;
    if (!activeAbilityIconUrl) {
      setActiveAbilityImg(null);
      return;
    }
    loadMapImage(activeAbilityIconUrl).then((img) => {
      if (!cancelled) setActiveAbilityImg(img);
    });
    return () => {
      cancelled = true;
    };
  }, [activeAbilityIconUrl]);

  const mapCasts = useMemo(
    () => casts.filter((c) => c.map === activeMap),
    [casts, activeMap]
  );

  const mapTopCombos = useMemo(() => {
    const map = new Map<
      string,
      { player: string; agent: string; ability: string; count: number }
    >();
    for (const c of mapCasts) {
      const key = `${c.player}|${c.agent}|${c.ability}`;
      const existing = map.get(key);
      if (existing) {
        existing.count += 1;
      } else {
        map.set(key, {
          player: c.player,
          agent: c.agent,
          ability: c.ability,
          count: 1,
        });
      }
    }
    return Array.from(map.values())
      .sort((a, b) => b.count - a.count)
      .slice(0, 6);
  }, [mapCasts]);

  useEffect(() => {
    const scopeKey = `${selectedTeam}|${activeMap}`;
    if (autoFocusedKeyRef.current !== scopeKey && mapTopCombos.length > 0) {
      autoFocusedKeyRef.current = scopeKey;
      const top = mapTopCombos[0];
      setSelectedPlayer(top.player);
      setSelectedAgent(top.agent);
      setSelectedAbility(top.ability);
    }
  }, [selectedTeam, activeMap, mapTopCombos]);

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

  const visibleCasts = useMemo(() => {
    return mapCasts.filter((c) => {
      if (selectedPlayer !== 'ALL' && c.player !== selectedPlayer) return false;
      if (selectedAgent !== 'ALL' && c.agent !== selectedAgent) return false;
      if (selectedAbility !== 'ALL' && c.ability !== selectedAbility) return false;
      if (onlyHighRate && c.rate_hz < 5) return false;
      return true;
    });
  }, [mapCasts, selectedPlayer, selectedAgent, selectedAbility, onlyHighRate]);

  const calloutStats = useMemo(() => {
    if (visibleCasts.length === 0) return [];
    const callouts = activeMapMeta?.callouts ?? [];
    const grouped = new Map<
      string,
      { zone: string; count: number; sumX: number; sumY: number }
    >();

    for (const c of visibleCasts) {
      const zone = getNearestCallout(c.x, c.y, callouts, bounds);
      const cur = grouped.get(zone) ?? { zone, count: 0, sumX: 0, sumY: 0 };
      cur.count += 1;
      cur.sumX += c.x;
      cur.sumY += c.y;
      grouped.set(zone, cur);
    }

    return Array.from(grouped.values())
      .map((g) => ({
        zone: g.zone,
        count: g.count,
        pct: Math.round((g.count / visibleCasts.length) * 100),
        cx: g.sumX / g.count,
        cy: g.sumY / g.count,
      }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 5);
  }, [visibleCasts, activeMapMeta, bounds]);

  const uniqueGames = useMemo(
    () => new Set(visibleCasts.map((c) => c.game_id)).size,
    [visibleCasts]
  );

  const highRatePct = useMemo(() => {
    if (visibleCasts.length === 0) return 0;
    const hz5 = visibleCasts.filter((c) => c.rate_hz === 5).length;
    return Math.round((hz5 / visibleCasts.length) * 100);
  }, [visibleCasts]);

  const isFilteredToSpecific =
    selectedPlayer !== 'ALL' ||
    selectedAgent !== 'ALL' ||
    selectedAbility !== 'ALL';

  const resetToAll = () => {
    setSelectedPlayer('ALL');
    setSelectedAgent('ALL');
    setSelectedAbility('ALL');
  };

  const applyZoomAt = (nextZoomRaw: number, cx: number, cy: number) => {
    const nextZoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, nextZoomRaw));
    setView((prev) => {
      if (nextZoom <= 1) return { zoom: 1, panX: 0, panY: 0 };
      const wx = (cx - prev.panX) / prev.zoom;
      const wy = (cy - prev.panY) / prev.zoom;
      return {
        zoom: nextZoom,
        panX: clampPan(cx - wx * nextZoom, nextZoom, CANVAS_SIZE),
        panY: clampPan(cy - wy * nextZoom, nextZoom, CANVAS_SIZE),
      };
    });
  };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = canvas.getBoundingClientRect();
      const mx = ((e.clientX - rect.left) / rect.width) * CANVAS_SIZE;
      const my = ((e.clientY - rect.top) / rect.height) * CANVAS_SIZE;
      const factor = e.deltaY < 0 ? 1.2 : 1 / 1.2;
      setView((prev) => {
        const nextZoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, prev.zoom * factor));
        if (nextZoom <= 1) return { zoom: 1, panX: 0, panY: 0 };
        const wx = (mx - prev.panX) / prev.zoom;
        const wy = (my - prev.panY) / prev.zoom;
        return {
          zoom: nextZoom,
          panX: clampPan(mx - wx * nextZoom, nextZoom, CANVAS_SIZE),
          panY: clampPan(my - wy * nextZoom, nextZoom, CANVAS_SIZE),
        };
      });
    };
    canvas.addEventListener('wheel', onWheel, { passive: false });
    return () => canvas.removeEventListener('wheel', onWheel);
  }, []);

  const takeaway = useMemo(() => {
    if (visibleCasts.length === 0) {
      return 'No casts match this filter. Try switching map or resetting filters.';
    }
    const topZone = calloutStats[0];
    const atk = visibleCasts.filter((c) => c.side === 'attacker').length;
    const def = visibleCasts.length - atk;
    const sideLean =
      def > atk * 1.25
        ? `Defense-heavy (${Math.round((def / visibleCasts.length) * 100)}% Def)`
        : atk > def * 1.25
          ? `Attack-heavy (${Math.round((atk / visibleCasts.length) * 100)}% Atk)`
          : `balanced (${Math.round((def / visibleCasts.length) * 100)}% Def / ${Math.round(
              (atk / visibleCasts.length) * 100
            )}% Atk)`;

    const subject =
      selectedPlayer !== 'ALL' && selectedAbility !== 'ALL'
        ? `${selectedPlayer}'s ${formatLabel(selectedAbility)}`
        : selectedAbility !== 'ALL'
          ? `${formatLabel(selectedAbility)}`
          : `${selectedTeam === 'ALL' ? 'Combined' : selectedTeam} utility`;

    if (topZone) {
      return `${subject} on ${formatLabel(activeMap)} is ${sideLean}, peaking at ${
        topZone.zone
      } (${topZone.pct}% of casts, n = ${topZone.count}).`;
    }
    return `${subject} on ${formatLabel(activeMap)} is ${sideLean} (n = ${visibleCasts.length}).`;
  }, [
    visibleCasts,
    calloutStats,
    selectedPlayer,
    selectedAbility,
    selectedTeam,
    activeMap,
  ]);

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
      ctx.strokeStyle = 'rgba(57, 152, 255, 0.22)';
      ctx.lineWidth = 1 / view.zoom;
      ctx.strokeRect(proj.ox, size - proj.oy - proj.drawH, proj.drawW, proj.drawH);
    }

    if (showHeatmap && visibleCasts.length > 0) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const baseRadius = visibleCasts.length > 500 ? 17 : 24;
      const radius = baseRadius / Math.pow(view.zoom, 0.45);
      const alpha = Math.max(
        0.035,
        Math.min(0.28, 18 / Math.sqrt(visibleCasts.length))
      );

      for (const c of visibleCasts) {
        const { px, py } = proj.toCanvas(c.x, c.y);
        const grad = ctx.createRadialGradient(px, py, 0, px, py, radius);
        if (c.side === 'attacker') {
          grad.addColorStop(0, `rgba(242, 95, 107, ${alpha})`);
          grad.addColorStop(0.55, `rgba(245, 185, 66, ${alpha * 0.5})`);
          grad.addColorStop(1, 'rgba(242, 95, 107, 0)');
        } else {
          grad.addColorStop(0, `rgba(57, 152, 255, ${alpha})`);
          grad.addColorStop(0.55, `rgba(45, 212, 164, ${alpha * 0.5})`);
          grad.addColorStop(1, 'rgba(57, 152, 255, 0)');
        }
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(px, py, radius, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
    ctx.restore();

    const step =
      visibleCasts.length > 1000 ? Math.ceil(visibleCasts.length / 1000) : 1;

    if (showInferredRays) {
      ctx.save();
      ctx.strokeStyle = 'rgba(245, 185, 66, 0.5)';
      ctx.lineWidth = 1.15;
      ctx.setLineDash([4, 4]);
      const rayGameUnits = 1100;
      for (let i = 0; i < visibleCasts.length; i += step) {
        const c = visibleCasts[i];
        const start = toScreen(c.x, c.y);
        const end = toScreen(
          c.x + c.vx * rayGameUnits,
          c.y + c.vy * rayGameUnits
        );
        ctx.beginPath();
        ctx.moveTo(start.sx, start.sy);
        ctx.lineTo(end.sx, end.sy);
        ctx.stroke();
      }
      ctx.restore();
    }

    if (showVectors) {
      const tickLen = 13 + (view.zoom - 1) * 3;
      const dotR = 2.5 + (view.zoom - 1) * 0.45;
      for (let i = 0; i < visibleCasts.length; i += step) {
        const c = visibleCasts[i];
        const { sx, sy } = toScreen(c.x, c.y);
        if (sx < -24 || sx > size + 24 || sy < -24 || sy > size + 24) continue;
        const { ux, uy } = proj.toUnitVector(c.vx, c.vy);
        const color = c.side === 'attacker' ? '#f25f6b' : '#3998ff';

        ctx.strokeStyle =
          c.side === 'attacker'
            ? 'rgba(242, 95, 107, 0.82)'
            : 'rgba(57, 152, 255, 0.82)';
        ctx.lineWidth = 1.3;
        ctx.beginPath();
        ctx.moveTo(sx, sy);
        ctx.lineTo(sx + ux * tickLen, sy + uy * tickLen);
        ctx.stroke();

        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(sx, sy, dotR, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Bold VALORANT Red Teardrop Site Pins (A / B / C)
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

    // VALORANT-Style Tactical Reticle + High-Contrast Callout Tags + Ability Icon
    if (showHotspots && calloutStats.length > 0) {
      calloutStats.slice(0, 3).forEach((spot, idx) => {
        const { sx, sy } = toScreen(spot.cx, spot.cy);
        if (sx < -40 || sx > size + 40 || sy < -40 || sy > size + 40) return;

        // Tactical reticle at centroid
        ctx.save();
        ctx.strokeStyle = 'rgba(238, 242, 248, 0.75)';
        ctx.lineWidth = 1.2;
        ctx.strokeRect(sx - 6, sy - 6, 12, 12);
        ctx.fillStyle = '#ff4655';
        ctx.fillRect(sx - 2, sy - 2, 4, 4);
        ctx.restore();

        const label = `${spot.zone.toUpperCase()}  ${spot.pct}%`;
        ctx.font = '700 10.5px "Space Grotesk", Inter, sans-serif';
        const textW = ctx.measureText(label).width;
        const hasIcon = Boolean(activeAbilityImg);
        const iconBox = hasIcon ? 20 : 0;
        const tagW = textW + 16 + iconBox;
        const tagH = 22;
        const rx = Math.min(size - tagW - 8, Math.max(8, sx + 10));
        const ry = Math.min(size - 38 - tagH, Math.max(8, sy - tagH / 2));

        // High-contrast light tactical tag (matching reference style)
        ctx.save();
        ctx.shadowColor = 'rgba(0, 0, 0, 0.5)';
        ctx.shadowBlur = 8;
        ctx.fillStyle = idx === 0 ? '#eef2f8' : 'rgba(226, 232, 240, 0.9)';
        ctx.beginPath();
        ctx.roundRect(rx, ry, tagW, tagH, 3);
        ctx.fill();
        ctx.restore();

        // Dark left icon badge if an official ability icon is loaded
        if (hasIcon && activeAbilityImg) {
          ctx.fillStyle = '#111622';
          ctx.beginPath();
          ctx.roundRect(rx, ry, iconBox, tagH, [3, 0, 0, 3]);
          ctx.fill();
          ctx.drawImage(activeAbilityImg, rx + 3, ry + 4, 14, 14);
        } else {
          ctx.fillStyle = idx === 0 ? '#ff4655' : '#3998ff';
          ctx.fillRect(rx, ry, 3, tagH);
        }

        ctx.fillStyle = '#0d1016';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(label, rx + iconBox + 8, ry + tagH / 2 + 0.5);
      });
      ctx.textBaseline = 'alphabetic';
    }

    ctx.fillStyle = 'rgba(10, 13, 18, 0.86)';
    ctx.fillRect(0, size - 28, size, 28);
    ctx.fillStyle = '#8a94a8';
    ctx.font = '600 10.5px "JetBrains Mono", monospace';
    ctx.textAlign = 'left';
    const hint =
      view.zoom > 1
        ? `ZOOM ${Math.round(view.zoom * 100)}% · DRAG TO PAN · SCROLL TO ZOOM`
        : 'SCROLL TO ZOOM · HOVER ANY CAST TO INSPECT';
    ctx.fillText(`${activeMap.toUpperCase()}  ·  ${hint}`, 14, size - 10);
  }, [
    bounds,
    visibleCasts,
    calloutStats,
    showHeatmap,
    showVectors,
    showHotspots,
    showInferredRays,
    showMinimap,
    activeMap,
    activeMapMeta,
    mapImage,
    activeAbilityImg,
    view,
  ]);

  const handleMouseDown = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (view.zoom <= 1) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const mx = ((e.clientX - rect.left) / rect.width) * CANVAS_SIZE;
    const my = ((e.clientY - rect.top) / rect.height) * CANVAS_SIZE;
    dragStartRef.current = { mx, my, panX: view.panX, panY: view.panY };
    setIsDragging(true);
    setHovered(null);
  };

  const handleMouseUpOrLeave = () => {
    dragStartRef.current = null;
    setIsDragging(false);
  };

  const handleCanvasMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas || !bounds) return;
    const rect = canvas.getBoundingClientRect();
    const mx = ((e.clientX - rect.left) / rect.width) * CANVAS_SIZE;
    const my = ((e.clientY - rect.top) / rect.height) * CANVAS_SIZE;

    const start = dragStartRef.current;
    if (start) {
      const nextPanX = start.panX + (mx - start.mx);
      const nextPanY = start.panY + (my - start.my);
      setView((prev) => ({
        ...prev,
        panX: clampPan(nextPanX, prev.zoom, CANVAS_SIZE),
        panY: clampPan(nextPanY, prev.zoom, CANVAS_SIZE),
      }));
      return;
    }

    if (visibleCasts.length === 0) return;
    const useMinimap = Boolean(showMinimap && activeMapMeta && mapImage);
    const proj = makeProjector(CANVAS_SIZE, useMinimap ? activeMapMeta : null, bounds);

    let closest: AbilityCast | null = null;
    let bestDistSq = 14 * 14;
    for (const c of visibleCasts) {
      const p = proj.toCanvas(c.x, c.y);
      const sx = p.px * view.zoom + view.panX;
      const sy = p.py * view.zoom + view.panY;
      const dSq = (sx - mx) ** 2 + (sy - my) ** 2;
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        closest = c;
      }
    }

    if (closest) {
      setHovered({
        cast: closest,
        callout: getNearestCallout(
          closest.x,
          closest.y,
          activeMapMeta?.callouts ?? [],
          bounds
        ),
        xPct: Math.min(76, Math.max(6, (mx / CANVAS_SIZE) * 100)),
        yPct: Math.min(82, Math.max(8, (my / CANVAS_SIZE) * 100)),
      });
    } else {
      setHovered(null);
    }
  };

  return (
    <div className="utility-layout">
      {/* Darkened Map Artwork Banner */}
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
            Utility Intelligence — {activeMap ? formatLabel(activeMap) : 'Select Map'}
          </h1>
          <p>{takeaway}</p>
        </div>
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

          {isFilteredToSpecific && (
            <button className="toggle-chip" onClick={resetToAll} title="Show all casts on map">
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
            className={`toggle-chip ${showHotspots ? 'active' : ''}`}
            onClick={() => setShowHotspots((v) => !v)}
          >
            <MapPin size={13} /> Top Zones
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
            <div className="ability-cell">
              {activeAbilityIconUrl && (
                <span className="ability-icon-wrap" style={{ width: 32, height: 32 }}>
                  <img
                    src={activeAbilityIconUrl}
                    alt={selectedAbility}
                    className="ability-icon"
                    style={{ width: 20, height: 20 }}
                  />
                </span>
              )}
              <div>
                <div className="card-title">
                  {selectedPlayer !== 'ALL' && selectedAbility !== 'ALL'
                    ? `${selectedPlayer} · ${formatLabel(selectedAbility)}`
                    : 'Tactical Spatial Map'}
                </div>
                <div className="card-sub" style={{ marginBottom: 0 }}>
                  Blue = Defense · Red = Attack · Callout Tags = Top 3 Clusters
                </div>
              </div>
            </div>
            <span className="badge accent">
              n = {visibleCasts.length.toLocaleString()} casts
            </span>
          </div>

          {!isFilteredToSpecific && visibleCasts.length > 400 && (
            <div className="density-hint">
              Showing all {visibleCasts.length.toLocaleString()} casts at once — click any
              setup on the right to isolate a single player &amp; ability.
            </div>
          )}

          <div className="canvas-wrap" style={{ position: 'relative' }}>
            <canvas
              ref={canvasRef}
              className="tactical-canvas"
              style={{
                cursor:
                  view.zoom > 1 ? (isDragging ? 'grabbing' : 'grab') : 'crosshair',
              }}
              onMouseDown={handleMouseDown}
              onMouseUp={handleMouseUpOrLeave}
              onMouseMove={handleCanvasMove}
              onMouseLeave={() => {
                handleMouseUpOrLeave();
                setHovered(null);
              }}
            />

            <div className="zoom-controls">
              <button
                className="zoom-btn"
                title="Zoom In"
                onClick={() => applyZoomAt(view.zoom * 1.35, CANVAS_SIZE / 2, CANVAS_SIZE / 2)}
                disabled={view.zoom >= MAX_ZOOM}
              >
                <ZoomIn size={14} />
              </button>
              <span className="zoom-readout">{Math.round(view.zoom * 100)}%</span>
              <button
                className="zoom-btn"
                title="Zoom Out"
                onClick={() => applyZoomAt(view.zoom / 1.35, CANVAS_SIZE / 2, CANVAS_SIZE / 2)}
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
                    {getAgentIcon(valAgents, hovered.cast.agent) && (
                      <img
                        src={getAgentIcon(valAgents, hovered.cast.agent)!}
                        alt={hovered.cast.agent}
                        className="agent-avatar"
                      />
                    )}
                    <strong>{hovered.cast.player}</strong>
                  </span>
                  <span>{formatLabel(hovered.cast.agent)}</span>
                </div>
                <div className="ct-ability ability-cell" style={{ marginTop: 6 }}>
                  {getAbilityIcon(valAgents, hovered.cast.agent, hovered.cast.ability) && (
                    <span className="ability-icon-wrap">
                      <img
                        src={getAbilityIcon(valAgents, hovered.cast.agent, hovered.cast.ability)!}
                        alt={hovered.cast.ability}
                        className="ability-icon"
                      />
                    </span>
                  )}
                  <span>{formatLabel(hovered.cast.ability)}</span>
                </div>
                <div className="ct-meta">
                  {hovered.callout} · {hovered.cast.side === 'defender' ? 'Defense' : 'Attack'} · Rd{' '}
                  {hovered.cast.round}
                </div>
              </div>
            )}
          </div>

          <div className="method-note">
            <Info size={14} style={{ flexShrink: 0, marginTop: 2 }} />
            <span>
              <strong>Observed vs. Inferred:</strong> Dots and aim ticks come directly from
              GRID 3D ability supplements projected onto Riot's map transform. Projected rays
              extend 11 m along the aim vector as a directional estimate only.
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
            <div className="card-title">Top Cast Callouts</div>
            <div className="card-sub">
              Exact {formatLabel(activeMap)} zones where this utility is cast most
            </div>
            <div className="sector-list">
              {calloutStats.map((s, idx) => (
                <div key={s.zone} className="sector-row">
                  <div className="sector-meta">
                    <span>
                      <strong style={{ color: idx === 0 ? '#60b0ff' : '#8a94a8', marginRight: 6 }}>
                        #{idx + 1}
                      </strong>
                      {s.zone}
                    </span>
                    <strong>
                      {s.pct}% <small>({s.count})</small>
                    </strong>
                  </div>
                  <div className="sector-bar-track">
                    <div className="sector-bar-fill" style={{ width: `${s.pct}%` }} />
                  </div>
                </div>
              ))}
              {calloutStats.length === 0 && (
                <div className="card-sub">No casts match the current filter.</div>
              )}
            </div>
          </div>

          <div className="card">
            <div className="card-title">Quick-Focus Setups on {formatLabel(activeMap)}</div>
            <div className="card-sub">
              Click any row to isolate that player &amp; ability on the map
            </div>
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
                {mapTopCombos.map((row) => {
                  const isActive =
                    selectedPlayer === row.player &&
                    selectedAbility === row.ability;
                  const agentImg = getAgentIcon(valAgents, row.agent);
                  const abImg = getAbilityIcon(valAgents, row.agent, row.ability);
                  return (
                    <tr
                      key={`${row.player}-${row.ability}`}
                      className={`clickable-row ${isActive ? 'active-row' : ''}`}
                      onClick={() => {
                        if (isActive) {
                          resetToAll();
                        } else {
                          setSelectedPlayer(row.player);
                          setSelectedAgent(row.agent);
                          setSelectedAbility(row.ability);
                        }
                      }}
                    >
                      <td>
                        <strong>{row.player}</strong>
                      </td>
                      <td>
                        <span className="agent-pill">
                          {agentImg && (
                            <img src={agentImg} alt={row.agent} className="agent-avatar" />
                          )}
                          {formatLabel(row.agent)}
                        </span>
                      </td>
                      <td>
                        <span className="ability-cell">
                          {abImg && (
                            <span className="ability-icon-wrap">
                              <img src={abImg} alt={row.ability} className="ability-icon" />
                            </span>
                          )}
                          <span>{formatLabel(row.ability)}</span>
                        </span>
                      </td>
                      <td>
                        <strong>{row.count}</strong>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
