import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Crosshair,
  Eye,
  Flame,
  Info,
  Layers,
  Map as MapIcon,
  MapPin,
  Maximize2,
  RotateCcw,
  Sparkles,
  Target,
  Users,
  Zap,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { AbilityCast, MapBounds, ScopeGame } from '../types/scope';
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

interface UtilityIntelligenceProps {
  games: ScopeGame[];
  casts: AbilityCast[];
  mapBounds: Record<string, MapBounds>;
  selectedTeam: string;
  selectedMap: string;
  onSelectMap: (map: string) => void;
}

interface HoveredCast {
  cast: AbilityCast;
  count: number;
  callout: string;
  xPct: number;
  yPct: number;
}

interface ViewTransform {
  zoom: number;
  panX: number;
  panY: number;
}

interface IconCluster {
  sx: number;
  sy: number;
  ux: number;
  uy: number;
  count: number;
  agent: string;
  ability: string;
  side: string;
  sample: AbilityCast;
}

const CANVAS_SIZE = 640;
const MIN_ZOOM = 1;
const MAX_ZOOM = 8;

const SMOKE_KEYWORDS = [
  'dark-cover',
  'sky-smoke',
  'poison-cloud',
  'nebula',
  'ruse',
  'cloudburst',
  'cyber-cage',
  'cove',
  'smoke',
];

function isSmokeAbility(slug: string): boolean {
  const s = slug.toLowerCase();
  return SMOKE_KEYWORDS.some((k) => s.includes(k));
}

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

/** Draws an in-game VALORANT observer teardrop token (teal = Def, coral-red = Atk) */
function drawObserverTeardrop(
  ctx: CanvasRenderingContext2D,
  sx: number,
  sy: number,
  ux: number,
  uy: number,
  radius: number,
  side: string,
  portraitImg: HTMLImageElement | undefined,
  fallbackText: string,
  count: number
) {
  const isAtk = side === 'attacker';
  const fill = isAtk ? '#e85b64' : '#64e2c8';
  const border = isAtk ? '#ff9ea4' : '#b7fff0';
  const angle = Math.atan2(uy, ux);

  ctx.save();
  ctx.translate(sx, sy);

  // Teardrop pointer rotated along aim vector
  ctx.save();
  ctx.rotate(angle);
  ctx.shadowColor = 'rgba(0, 0, 0, 0.55)';
  ctx.shadowBlur = 6;
  ctx.fillStyle = fill;
  ctx.beginPath();
  ctx.arc(0, 0, radius + 2.2, Math.PI * 0.24, Math.PI * 1.76, false);
  ctx.lineTo(radius + 9.5, 0);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  // Dark portrait backing
  ctx.fillStyle = '#121720';
  ctx.beginPath();
  ctx.arc(0, 0, radius, 0, Math.PI * 2);
  ctx.fill();

  // Clipped Agent portrait
  if (portraitImg) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(0, 0, radius - 0.5, 0, Math.PI * 2);
    ctx.clip();
    ctx.drawImage(
      portraitImg,
      -radius + 0.5,
      -radius + 0.5,
      (radius - 0.5) * 2,
      (radius - 0.5) * 2
    );
    ctx.restore();
  } else {
    ctx.fillStyle = '#eef2f8';
    ctx.font = '700 8.5px "Space Grotesk", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(fallbackText, 0, 0.5);
  }

  // Crisp inner ring
  ctx.strokeStyle = border;
  ctx.lineWidth = 1.25;
  ctx.beginPath();
  ctx.arc(0, 0, radius, 0, Math.PI * 2);
  ctx.stroke();

  // Subtle count badge if multiple casts are clustered
  if (count > 1) {
    const txt = count > 99 ? '99+' : String(count);
    ctx.font = '700 8px "JetBrains Mono", monospace';
    const tw = ctx.measureText(txt).width;
    const pw = Math.max(14, tw + 6);
    const ph = 12;
    const bx = radius * 0.48;
    const by = -radius * 0.95;

    ctx.fillStyle = '#0d1117';
    ctx.beginPath();
    ctx.roundRect(bx, by, pw, ph, 5);
    ctx.fill();
    ctx.strokeStyle = fill;
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(txt, bx + pw / 2, by + ph / 2 + 0.5);
  }

  ctx.restore();
}

function buildIconClusters(
  casts: AbilityCast[],
  toScreen: (x: number, y: number) => { sx: number; sy: number },
  toUnitVector: (vx: number, vy: number) => { ux: number; uy: number },
  mergeRadius: number
): IconCluster[] {
  const rSq = mergeRadius * mergeRadius;
  const raw: Array<{
    sumX: number;
    sumY: number;
    sumUx: number;
    sumUy: number;
    count: number;
    agent: string;
    ability: string;
    side: string;
    sample: AbilityCast;
  }> = [];

  for (const c of casts) {
    const { sx, sy } = toScreen(c.x, c.y);
    if (sx < -32 || sx > CANVAS_SIZE + 32 || sy < -32 || sy > CANVAS_SIZE + 32) {
      continue;
    }
    const { ux, uy } = toUnitVector(c.vx, c.vy);

    let matched = false;
    for (let i = 0; i < raw.length; i++) {
      const g = raw[i];
      if (g.ability !== c.ability || g.side !== c.side || g.agent !== c.agent) {
        continue;
      }
      const cx = g.sumX / g.count;
      const cy = g.sumY / g.count;
      if ((cx - sx) ** 2 + (cy - sy) ** 2 <= rSq) {
        g.sumX += sx;
        g.sumY += sy;
        g.sumUx += ux;
        g.sumUy += uy;
        g.count += 1;
        matched = true;
        break;
      }
    }

    if (!matched) {
      raw.push({
        sumX: sx,
        sumY: sy,
        sumUx: ux,
        sumUy: uy,
        count: 1,
        agent: c.agent,
        ability: c.ability,
        side: c.side,
        sample: c,
      });
    }
  }

  return raw
    .map((g) => {
      const vLen = Math.hypot(g.sumUx, g.sumUy) || 1;
      return {
        sx: g.sumX / g.count,
        sy: g.sumY / g.count,
        ux: g.sumUx / vLen,
        uy: g.sumUy / vLen,
        count: g.count,
        agent: g.agent,
        ability: g.ability,
        side: g.side,
        sample: g.sample,
      };
    })
    .sort((a, b) => a.count - b.count);
}

export default function UtilityIntelligence({
  games,
  casts,
  mapBounds,
  selectedTeam,
  selectedMap,
  onSelectMap,
}: UtilityIntelligenceProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const clustersRef = useRef<IconCluster[]>([]);

  const [valMaps, setValMaps] = useState<Record<string, ValorantMapMeta>>({});
  const [valAgents, setValAgents] = useState<Record<string, ValorantAgentAssets>>({});
  const [mapImage, setMapImage] = useState<HTMLImageElement | null>(null);
  const [agentImageMap, setAgentImageMap] = useState<Record<string, HTMLImageElement>>({});
  const [abilityImageMap, setAbilityImageMap] = useState<Record<string, HTMLImageElement>>({});

  const [selectedGameId, setSelectedGameId] = useState<string>('ALL');
  const [selectedPlayer, setSelectedPlayer] = useState<string>('ALL');
  const [selectedAgent, setSelectedAgent] = useState<string>('ALL');
  const [selectedAbility, setSelectedAbility] = useState<string>('ALL');
  const [selectedRound, setSelectedRound] = useState<string>('ALL');
  const [localSide, setLocalSide] = useState<'ALL' | 'defender' | 'attacker'>('ALL');
  const [onlyHighRate, setOnlyHighRate] = useState<boolean>(false);
  const [focusedZone, setFocusedZone] = useState<string | null>(null);

  const [showMinimap, setShowMinimap] = useState<boolean>(true);
  const [markerStyle, setMarkerStyle] = useState<'observer' | 'ability'>('observer');
  const [showUtilityZones, setShowUtilityZones] = useState<boolean>(true);
  const [showHeatmap, setShowHeatmap] = useState<boolean>(false);
  const [showHotspots, setShowHotspots] = useState<boolean>(false);

  const [view, setView] = useState<ViewTransform>({ zoom: 1, panX: 0, panY: 0 });
  const [isDragging, setIsDragging] = useState<boolean>(false);
  const dragStartRef = useRef<{ mx: number; my: number; panX: number; panY: number } | null>(null);

  const [hovered, setHovered] = useState<HoveredCast | null>(null);
  const [cursorCallout, setCursorCallout] = useState<string>('');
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

  const resetKey = `${activeMap}:${selectedTeam}`;
  const [prevResetKey, setPrevResetKey] = useState(resetKey);
  if (prevResetKey !== resetKey) {
    setPrevResetKey(resetKey);
    setView({ zoom: 1, panX: 0, panY: 0 });
    setSelectedGameId('ALL');
    setSelectedRound('ALL');
    setLocalSide('ALL');
    setFocusedZone(null);
    setCursorCallout('');
  }

  const activeMapMeta = valMaps[activeMap.toLowerCase()] ?? null;
  const bounds = mapBounds[activeMap];

  useEffect(() => {
    let cancelled = false;
    if (!activeMapMeta) {
      Promise.resolve().then(() => { if (!cancelled) setMapImage(null); });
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

  const mapGames = useMemo(() => {
    const gameIdsWithCasts = new Set(mapCasts.map((c) => c.game_id));
    return games
      .filter((g) => g.map === activeMap && gameIdsWithCasts.has(g.game_id))
      .map((g) => {
        let label = `${g.team1_name} vs ${g.team2_name} (${g.team1_score}–${g.team2_score}) · ${g.date}`;
        if (selectedTeam !== 'ALL') {
          const isT1 = g.team1_name === selectedTeam;
          const opp = isT1 ? g.team2_name : g.team1_name;
          const myScore = isT1 ? g.team1_score : g.team2_score;
          const oppScore = isT1 ? g.team2_score : g.team1_score;
          label = `vs ${opp} (${myScore}–${oppScore}) · ${g.date}`;
        }
        return { id: g.game_id, label };
      });
  }, [games, mapCasts, activeMap, selectedTeam]);

  const gameCasts = useMemo(() => {
    if (selectedGameId === 'ALL') return mapCasts;
    return mapCasts.filter((c) => c.game_id === selectedGameId);
  }, [mapCasts, selectedGameId]);

  // Preload official Agent portraits + Ability icons for this map
  useEffect(() => {
    if (Object.keys(valAgents).length === 0 || mapCasts.length === 0) return;
    let cancelled = false;
    const abilityPairs = new Map<string, string>();
    const agentUrls = new Map<string, string>();

    for (const c of mapCasts) {
      if (!agentUrls.has(c.agent)) {
        const agUrl = getAgentIcon(valAgents, c.agent);
        if (agUrl) agentUrls.set(c.agent, agUrl);
      }
      const key = `${c.agent}|${c.ability}`;
      if (!abilityPairs.has(key)) {
        const abUrl = getAbilityIcon(valAgents, c.agent, c.ability);
        if (abUrl) abilityPairs.set(key, abUrl);
      }
    }

    Promise.all(
      Array.from(agentUrls.entries()).map(async ([ag, url]) => {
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

    Promise.all(
      Array.from(abilityPairs.entries()).map(async ([key, url]) => {
        const img = await loadMapImage(url);
        return [key, img] as const;
      })
    ).then((entries) => {
      if (cancelled) return;
      const loaded: Record<string, HTMLImageElement> = {};
      for (const [key, img] of entries) {
        if (img) loaded[key] = img;
      }
      setAbilityImageMap((prev) => ({ ...prev, ...loaded }));
    });

    return () => {
      cancelled = true;
    };
  }, [mapCasts, valAgents]);

  const activeAbilityIconUrl = useMemo(() => {
    if (selectedAgent === 'ALL' || selectedAbility === 'ALL') return null;
    return getAbilityIcon(valAgents, selectedAgent, selectedAbility);
  }, [valAgents, selectedAgent, selectedAbility]);

  const rosterChips = useMemo(() => {
    const grouped = new Map<
      string,
      { player: string; count: number; agents: Map<string, number> }
    >();
    for (const c of gameCasts) {
      let entry = grouped.get(c.player);
      if (!entry) {
        entry = { player: c.player, count: 0, agents: new Map() };
        grouped.set(c.player, entry);
      }
      entry.count += 1;
      entry.agents.set(c.agent, (entry.agents.get(c.agent) ?? 0) + 1);
    }
    return Array.from(grouped.values())
      .map((e) => {
        const topAgent =
          Array.from(e.agents.entries()).sort((a, b) => b[1] - a[1])[0]?.[0] ?? '';
        return { player: e.player, agent: topAgent, count: e.count };
      })
      .sort((a, b) => b.count - a.count)
      .slice(0, 6);
  }, [gameCasts]);

  const mapTopCombos = useMemo(() => {
    const map = new Map<
      string,
      { player: string; agent: string; ability: string; count: number }
    >();
    for (const c of gameCasts) {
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
  }, [gameCasts]);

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
    () => Array.from(new Set(gameCasts.map((c) => c.player))).sort(),
    [gameCasts]
  );
  const agents = useMemo(
    () => Array.from(new Set(gameCasts.map((c) => c.agent))).sort(),
    [gameCasts]
  );
  const abilities = useMemo(
    () =>
      Array.from(
        new Set(
          gameCasts
            .filter((c) => selectedAgent === 'ALL' || c.agent === selectedAgent)
            .map((c) => c.ability)
        )
      ).sort(),
    [gameCasts, selectedAgent]
  );

  const availableRounds = useMemo(
    () => Array.from(new Set(gameCasts.map((c) => c.round))).sort((a, b) => a - b),
    [gameCasts]
  );

  const visibleCasts = useMemo(() => {
    return gameCasts.filter((c) => {
      if (selectedPlayer !== 'ALL' && c.player !== selectedPlayer) return false;
      if (selectedAgent !== 'ALL' && c.agent !== selectedAgent) return false;
      if (selectedAbility !== 'ALL' && c.ability !== selectedAbility) return false;
      if (localSide !== 'ALL' && c.side !== localSide) return false;
      if (selectedRound === 'PISTOL' && c.round !== 1 && c.round !== 13) return false;
      if (selectedRound === 'EARLY' && ![2, 3, 14, 15].includes(c.round)) return false;
      if (
        selectedRound === 'GUN' &&
        !((c.round >= 4 && c.round <= 12) || (c.round >= 16 && c.round <= 24))
      ) {
        return false;
      }
      if (selectedRound === 'OT' && c.round < 25) return false;
      if (selectedRound.startsWith('NUM:') && c.round !== Number(selectedRound.slice(4))) {
        return false;
      }
      if (onlyHighRate && c.rate_hz < 5) return false;
      return true;
    });
  }, [
    gameCasts,
    selectedPlayer,
    selectedAgent,
    selectedAbility,
    localSide,
    selectedRound,
    onlyHighRate,
  ]);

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
    selectedGameId !== 'ALL' ||
    selectedPlayer !== 'ALL' ||
    selectedAgent !== 'ALL' ||
    selectedAbility !== 'ALL' ||
    selectedRound !== 'ALL' ||
    localSide !== 'ALL';

  const resetToAll = () => {
    setSelectedGameId('ALL');
    setSelectedPlayer('ALL');
    setSelectedAgent('ALL');
    setSelectedAbility('ALL');
    setSelectedRound('ALL');
    setLocalSide('ALL');
    setFocusedZone(null);
    setView({ zoom: 1, panX: 0, panY: 0 });
  };

  const applyZoomAt = (nextZoomRaw: number, cx: number, cy: number) => {
    const nextZoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, nextZoomRaw));
    if (nextZoom <= 1) setFocusedZone(null);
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

  const focusOnCallout = (spot: { zone: string; cx: number; cy: number }) => {
    if (!bounds) return;
    if (focusedZone === spot.zone && view.zoom > 1.2) {
      setView({ zoom: 1, panX: 0, panY: 0 });
      setFocusedZone(null);
      return;
    }
    const useMinimap = Boolean(showMinimap && activeMapMeta && mapImage);
    const proj = makeProjector(CANVAS_SIZE, useMinimap ? activeMapMeta : null, bounds);
    const { px, py } = proj.toCanvas(spot.cx, spot.cy);
    const targetZoom = 3.6;
    setView({
      zoom: targetZoom,
      panX: clampPan(CANVAS_SIZE / 2 - px * targetZoom, targetZoom, CANVAS_SIZE),
      panY: clampPan(CANVAS_SIZE / 2 - py * targetZoom, targetZoom, CANVAS_SIZE),
    });
    setFocusedZone(spot.zone);
  };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = canvas.getBoundingClientRect();
      const mx = ((e.clientX - rect.left) / rect.width) * CANVAS_SIZE;
      const my = ((e.clientY - rect.top) / rect.height) * CANVAS_SIZE;
      const factor = e.deltaY < 0 ? 1.25 : 1 / 1.25;
      setView((prev) => {
        const nextZoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, prev.zoom * factor));
        if (nextZoom <= 1) {
          setFocusedZone(null);
          return { zoom: 1, panX: 0, panY: 0 };
        }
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
      return 'No casts match this filter. Try switching match, round, or resetting filters.';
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
        : selectedPlayer !== 'ALL'
          ? `${selectedPlayer}'s utility`
          : selectedAbility !== 'ALL'
            ? `${formatLabel(selectedAbility)}`
            : `${selectedTeam === 'ALL' ? 'Combined' : selectedTeam} utility`;

    const roundText =
      selectedRound === 'PISTOL'
        ? ' in Pistol Rounds'
        : selectedRound === 'EARLY'
          ? ' in Anti-Eco/Bonus Rounds'
          : selectedRound === 'GUN'
            ? ' in Gun Rounds'
            : selectedRound === 'OT'
              ? ' in Overtime'
              : selectedRound.startsWith('NUM:')
                ? ` in Round ${selectedRound.slice(4)}`
                : '';

    if (topZone) {
      return `${subject} on ${formatLabel(activeMap)}${roundText} is ${sideLean}, peaking at ${
        topZone.zone
      } (${topZone.pct}% of casts, n = ${topZone.count}).`;
    }
    return `${subject} on ${formatLabel(activeMap)}${roundText} is ${sideLean} (n = ${visibleCasts.length}).`;
  }, [
    visibleCasts,
    calloutStats,
    selectedPlayer,
    selectedAbility,
    selectedRound,
    selectedTeam,
    activeMap,
  ]);

  const counterRead = useMemo(() => {
    if (visibleCasts.length === 0) return null;
    const top = calloutStats[0];
    const second = calloutStats[1];
    const atk = visibleCasts.filter((c) => c.side === 'attacker').length;
    const def = visibleCasts.length - atk;
    const defPct = Math.round((def / visibleCasts.length) * 100);
    const atkPct = 100 - defPct;
    const subject =
      selectedPlayer !== 'ALL' && selectedAbility !== 'ALL'
        ? `${selectedPlayer}'s ${formatLabel(selectedAbility)}`
        : selectedPlayer !== 'ALL'
          ? `${selectedPlayer}`
          : selectedAbility !== 'ALL'
            ? formatLabel(selectedAbility)
            : 'Their utility';

    if (selectedGameId !== 'ALL' && selectedRound.startsWith('NUM:')) {
      const rd = selectedRound.slice(4);
      return {
        tag: `ROUND ${rd} REPLAY`,
        headline: `${visibleCasts.length} casts logged around ${top?.zone ?? formatLabel(activeMap)}`,
        action: `Use < and > to step through adjacent rounds in this match and see whether ${subject} repeats this ${
          top?.zone ?? 'zone'
        } protocol or adapts mid-half.`,
      };
    }

    if (defPct >= 60 && top) {
      return {
        tag: 'COUNTER DEFENSE',
        headline: `${subject} anchors ${top.zone} (${top.pct}% · n = ${top.count})`,
        action: `Expect early stall utility at ${top.zone}${
          second ? ` and ${second.zone}` : ''
        }. Default for 15–20 s to bait this util out before committing, or fast-hit the opposite lane while their anchor is tied up.`,
      };
    }

    if (atkPct >= 60 && top) {
      return {
        tag: 'COUNTER ATTACK',
        headline: `${subject} stages heavily from ${top.zone} (${top.pct}% · n = ${top.count})`,
        action: `Pre-place early info or anti-flash utility toward ${top.zone}. Once you hear this cast, call an early rotation before the full execute lands.`,
      };
    }

    return {
      tag: 'TACTICAL READ',
      headline: `Balanced utility (${defPct}% Def / ${atkPct}% Atk) centered on ${top?.zone ?? formatLabel(activeMap)}`,
      action: `Flip the Def / Atk switch above the map to separate their site-hold anchors from their Attack executes around ${
        top?.zone ?? 'key choke points'
      }.`,
    };
  }, [
    visibleCasts,
    calloutStats,
    selectedPlayer,
    selectedAbility,
    selectedGameId,
    selectedRound,
    activeMap,
  ]);

  // Render clean VALORANT Observer Minimap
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

    // Subtle observer slate backdrop
    const bgGrad = ctx.createRadialGradient(size / 2, size / 2, 40, size / 2, size / 2, size * 0.72);
    bgGrad.addColorStop(0, '#141923');
    bgGrad.addColorStop(1, '#0b0e14');
    ctx.fillStyle = bgGrad;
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
      ctx.globalAlpha = 0.92;
      ctx.drawImage(mapImage, proj.pad, proj.pad, proj.drawSize, proj.drawSize);
      ctx.restore();
    } else if (proj.mode === 'bounds') {
      ctx.strokeStyle = 'rgba(100, 226, 200, 0.24)';
      ctx.lineWidth = 1 / view.zoom;
      ctx.strokeRect(proj.ox, size - proj.oy - proj.drawH, proj.drawW, proj.drawH);
    }

    if (showHeatmap && visibleCasts.length > 0) {
      ctx.save();
      ctx.fillStyle = "rgba(8, 12, 20, 0.50)";
      ctx.fillRect(0, 0, size, size);

      ctx.globalCompositeOperation = "screen";
      const baseRadius = visibleCasts.length > 500 ? 28 : 36;
      const radius = baseRadius / Math.pow(view.zoom, 0.45);
      const alpha = Math.max(0.14, Math.min(0.45, 22 / Math.sqrt(visibleCasts.length)));

      for (const c of visibleCasts) {
        const { px, py } = proj.toCanvas(c.x, c.y);
        const grad = ctx.createRadialGradient(px, py, 0, px, py, radius);
        if (c.side === "attacker") {
          grad.addColorStop(0, `rgba(251, 113, 133, ${alpha})`);
          grad.addColorStop(0.5, `rgba(232, 91, 100, ${alpha * 0.45})`);
          grad.addColorStop(1, "rgba(232, 91, 100, 0)");
        } else {
          grad.addColorStop(0, `rgba(45, 212, 191, ${alpha})`);
          grad.addColorStop(0.5, `rgba(100, 226, 200, ${alpha * 0.45})`);
          grad.addColorStop(1, "rgba(100, 226, 200, 0)");
        }
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(px, py, radius, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
    ctx.restore();

    // Official minimaps already include clean native A / B / C callouts

    const mergeRadius = view.zoom >= 4.5 ? 8 : view.zoom >= 2.8 ? 14 : view.zoom >= 1.8 ? 22 : 34;
    const clusters = buildIconClusters(
      visibleCasts,
      toScreen,
      proj.toUnitVector,
      mergeRadius
    );
    clustersRef.current = showHeatmap ? [] : clusters;

    if (!showHeatmap) {
      if (showUtilityZones) {
        const showNonSmokeChips = clusters.length <= 16 || view.zoom >= 1.8;
        for (const cl of clusters) {
          const isSmoke = isSmokeAbility(cl.ability);
          const offset = (isSmoke ? 32 : 28) * Math.sqrt(view.zoom);
          const ux = cl.sx + cl.ux * offset;
          const uy = cl.sy + cl.uy * offset;
          const abImg = abilityImageMap[`${cl.agent}|${cl.ability}`];

          if (isSmoke) {
            const domeR = (14 + Math.min(6, Math.sqrt(cl.count))) * Math.pow(view.zoom, 0.35);
            ctx.save();
            ctx.fillStyle = "rgba(24, 26, 32, 0.78)";
            ctx.beginPath();
            ctx.arc(ux, uy, domeR, 0, Math.PI * 2);
            ctx.fill();
            ctx.strokeStyle =
              cl.side === "attacker"
                ? "rgba(232, 91, 100, 0.4)"
                : "rgba(100, 226, 200, 0.4)";
            ctx.lineWidth = 1.1;
            ctx.stroke();
            ctx.restore();
          } else if (markerStyle === "observer" && abImg && showNonSmokeChips) {
            ctx.save();
            ctx.fillStyle = "rgba(18, 24, 26, 0.88)";
            ctx.beginPath();
            ctx.arc(ux, uy, 8, 0, Math.PI * 2);
            ctx.fill();
            ctx.strokeStyle =
              cl.side === "attacker"
                ? "rgba(232, 91, 100, 0.55)"
                : "rgba(100, 226, 200, 0.55)";
            ctx.lineWidth = 1;
            ctx.stroke();
            ctx.drawImage(abImg, ux - 5, uy - 5, 10, 10);
            ctx.restore();
          }
        }
      }

      for (const cl of clusters) {
        const badgeR = cl.count >= 10 ? 12.5 : cl.count >= 3 ? 11.2 : 10;
        if (markerStyle === "observer") {
          drawObserverTeardrop(
            ctx,
            cl.sx,
            cl.sy,
            cl.ux,
            cl.uy,
            badgeR,
            cl.side,
            agentImageMap[cl.agent],
            cl.agent.slice(0, 2).toUpperCase(),
            cl.count
          );
        } else {
          const isAtk = cl.side === "attacker";
          const ringColor = isAtk ? "#e85b64" : "#64e2c8";
          const abImg = abilityImageMap[`${cl.agent}|${cl.ability}`];
          ctx.save();
          ctx.shadowColor = "rgba(0, 0, 0, 0.55)";
          ctx.shadowBlur = 6;
          ctx.fillStyle = "#121720";
          ctx.beginPath();
          ctx.arc(cl.sx, cl.sy, badgeR, 0, Math.PI * 2);
          ctx.fill();
          ctx.shadowColor = "transparent";
          ctx.strokeStyle = ringColor;
          ctx.lineWidth = 1.5;
          ctx.stroke();
          if (abImg) {
            const s = badgeR * 1.25;
            ctx.drawImage(abImg, cl.sx - s / 2, cl.sy - s / 2, s, s);
          }
          ctx.restore();
        }
      }
    }

    // Optional Top-3 Zone Callout Tags (off by default for clean observer look)
    if (showHotspots && calloutStats.length > 0) {
      calloutStats.slice(0, 3).forEach((spot, idx) => {
        const { sx, sy } = toScreen(spot.cx, spot.cy);
        if (sx < -40 || sx > size + 40 || sy < -40 || sy > size + 40) return;

        const label = `${spot.zone.toUpperCase()}  ${spot.pct}%`;
        ctx.font = '700 10px "Space Grotesk", Inter, sans-serif';
        const textW = ctx.measureText(label).width;
        const tagW = textW + 16;
        const tagH = 20;
        const rx = Math.min(size - tagW - 8, Math.max(8, sx + 14));
        const ry = Math.min(size - 44 - tagH, Math.max(8, sy - tagH - 6));

        ctx.save();
        ctx.fillStyle =
          focusedZone === spot.zone
            ? '#64e2c8'
            : idx === 0
              ? 'rgba(238, 242, 248, 0.92)'
              : 'rgba(20, 24, 33, 0.88)';
        ctx.beginPath();
        ctx.roundRect(rx, ry, tagW, tagH, 4);
        ctx.fill();
        ctx.fillStyle =
          focusedZone === spot.zone || idx === 0 ? '#0d1016' : '#eef2f8';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(label, rx + 8, ry + tagH / 2 + 0.5);
        ctx.restore();
      });
    }

    // Clean in-game style bottom callout label (e.g., "A Lobby")
    const bottomTitle =
      hovered?.callout || cursorCallout || calloutStats[0]?.zone || formatLabel(activeMap);
    ctx.save();
    ctx.font = '600 14px "Space Grotesk", Inter, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.shadowColor = 'rgba(0, 0, 0, 0.8)';
    ctx.shadowBlur = 8;
    ctx.fillStyle = '#eef2f8';
    ctx.fillText(bottomTitle, size / 2, size - 18);
    ctx.restore();
  }, [
    bounds,
    visibleCasts,
    calloutStats,
    showHeatmap,
    markerStyle,
    showUtilityZones,
    showHotspots,
    showMinimap,
    activeMap,
    activeMapMeta,
    mapImage,
    agentImageMap,
    abilityImageMap,
    focusedZone,
    hovered,
    cursorCallout,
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

    // Update bottom callout label based on cursor position over map
    if (activeMapMeta && activeMapMeta.callouts.length > 0) {
      const proj = makeProjector(CANVAS_SIZE, activeMapMeta, bounds);
      let bestZone = '';
      let bestD = Infinity;
      for (const c of activeMapMeta.callouts) {
        const p = proj.toCanvas(c.location.x, c.location.y);
        const sx = p.px * view.zoom + view.panX;
        const sy = p.py * view.zoom + view.panY;
        const d = (sx - mx) ** 2 + (sy - my) ** 2;
        if (d < bestD) {
          bestD = d;
          bestZone = formatCalloutName(c);
        }
      }
      if (bestZone) setCursorCallout(bestZone);
    }

    const clusters = clustersRef.current;
    if (clusters.length === 0) return;

    let closest: IconCluster | null = null;
    let bestDistSq = 18 * 18;
    for (let i = clusters.length - 1; i >= 0; i--) {
      const cl = clusters[i];
      const dSq = (cl.sx - mx) ** 2 + (cl.sy - my) ** 2;
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        closest = cl;
      }
    }

    if (closest) {
      setHovered({
        cast: closest.sample,
        count: closest.count,
        callout: getNearestCallout(
          closest.sample.x,
          closest.sample.y,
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

      {/* Sub-filter bar */}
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
            value={selectedGameId}
            onChange={(e) => {
              setSelectedGameId(e.target.value);
              setSelectedRound('ALL');
            }}
          >
            <option value="ALL">All Matches ({mapGames.length})</option>
            {mapGames.map((g) => (
              <option key={g.id} value={g.id}>
                {g.label}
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
                <option value="PISTOL">Pistol Rounds (Rd 1 &amp; 13)</option>
                <option value="EARLY">Anti-Eco / Bonus (Rd 2–3, 14–15)</option>
                <option value="GUN">Gun Rounds (Rd 4–12, 16–24)</option>
                <option value="OT">Overtime (Rd 25+)</option>
              </optgroup>
              <optgroup label="Specific Round">
                {availableRounds.map((r) => (
                  <option key={r} value={`NUM:${r}`}>
                    Round {r}{r === 1 || r === 13 ? ' (Pistol)' : ''}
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

          {isFilteredToSpecific && (
            <button className="toggle-chip" onClick={resetToAll} title="Reset all map filters">
              <RotateCcw size={12} /> Reset
            </button>
          )}
        </div>

        <div className="toggle-group">
          <button
            className={`toggle-chip ${markerStyle === 'observer' ? 'active' : ''}`}
            onClick={() =>
              setMarkerStyle((m) => (m === 'observer' ? 'ability' : 'observer'))
            }
          >
            {markerStyle === 'observer' ? <Users size={13} /> : <Sparkles size={13} />}
            {markerStyle === 'observer' ? 'Observer Tokens' : 'Ability Icons'}
          </button>
          <button
            className={`toggle-chip ${showUtilityZones ? 'active' : ''}`}
            onClick={() => setShowUtilityZones((v) => !v)}
          >
            <Target size={13} /> Smokes &amp; Util <span className="tag-inf">INF</span>
          </button>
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
            <Flame size={13} /> Heatmap
          </button>
          <button
            className={`toggle-chip ${showHotspots ? 'active' : ''}`}
            onClick={() => setShowHotspots((v) => !v)}
          >
            <MapPin size={13} /> Zone Tags
          </button>
          <button
            className={`toggle-chip ${onlyHighRate ? 'active' : ''}`}
            onClick={() => setOnlyHighRate((v) => !v)}
          >
            <Eye size={13} /> 5 Hz Only
          </button>
        </div>
      </div>

      {/* Main Split */}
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
                    : selectedPlayer !== 'ALL'
                      ? `${selectedPlayer} · All Abilities`
                      : 'Observer Tactical Minimap'}
                </div>
                <div className="card-sub" style={{ marginBottom: 0 }}>
                  {showHeatmap ? "Teal = Defense density · Coral = Attack density" : "Teal = Defense · Coral = Attack · Pointer = Facing · Dark spheres = Smokes"}
                </div>
              </div>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              {selectedGameId !== 'ALL' && (
                <span
                  className="badge"
                  style={{ color: '#64e2c8', borderColor: 'rgba(100,226,200,0.4)' }}
                >
                  REPLAY MODE
                </span>
              )}
              <span className="badge accent">
                n = {visibleCasts.length.toLocaleString()} casts
              </span>
            </div>
          </div>

          <div className="quick-bar">
            <div className="roster-strip">
              <button
                type="button"
                className={`roster-chip ${selectedPlayer === 'ALL' ? 'active' : ''}`}
                onClick={() => {
                  setSelectedPlayer('ALL');
                  setSelectedAgent('ALL');
                  setSelectedAbility('ALL');
                }}
              >
                All Roster
              </button>
              {rosterChips.map((p) => {
                const agIcon = getAgentIcon(valAgents, p.agent);
                const active = selectedPlayer === p.player;
                return (
                  <button
                    key={p.player}
                    type="button"
                    className={`roster-chip ${active ? 'active' : ''}`}
                    onClick={() => {
                      if (active) {
                        setSelectedPlayer('ALL');
                        setSelectedAgent('ALL');
                        setSelectedAbility('ALL');
                      } else {
                        setSelectedPlayer(p.player);
                        setSelectedAgent('ALL');
                        setSelectedAbility('ALL');
                      }
                    }}
                  >
                    {agIcon && (
                      <img
                        src={agIcon}
                        alt={p.agent}
                        className="agent-avatar"
                        style={{ width: 18, height: 18 }}
                      />
                    )}
                    <span>{p.player}</span>
                  </button>
                );
              })}
            </div>

            <div className="side-segmented">
              <button
                type="button"
                className={localSide === 'ALL' ? 'active' : ''}
                onClick={() => setLocalSide('ALL')}
              >
                Both
              </button>
              <button
                type="button"
                className={localSide === 'defender' ? 'active def' : ''}
                onClick={() => setLocalSide('defender')}
              >
                Def
              </button>
              <button
                type="button"
                className={localSide === 'attacker' ? 'active atk' : ''}
                onClick={() => setLocalSide('attacker')}
              >
                Atk
              </button>
            </div>
          </div>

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
                setCursorCallout('');
              }}
            />

            <div className="zoom-controls">
              <button
                className="zoom-btn"
                title="Zoom In"
                onClick={() => applyZoomAt(view.zoom * 1.45, CANVAS_SIZE / 2, CANVAS_SIZE / 2)}
                disabled={view.zoom >= MAX_ZOOM}
              >
                <ZoomIn size={14} />
              </button>
              <span className="zoom-readout">{Math.round(view.zoom * 100)}%</span>
              <button
                className="zoom-btn"
                title="Zoom Out"
                onClick={() => applyZoomAt(view.zoom / 1.45, CANVAS_SIZE / 2, CANVAS_SIZE / 2)}
                disabled={view.zoom <= MIN_ZOOM}
              >
                <ZoomOut size={14} />
              </button>
              {view.zoom > 1 && (
                <button
                  className="zoom-btn"
                  title="Reset View"
                  onClick={() => {
                    setView({ zoom: 1, panX: 0, panY: 0 });
                    setFocusedZone(null);
                  }}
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
                  {hovered.count > 1
                    ? `${hovered.count} casts · ${hovered.callout} · ${
                        hovered.cast.side === 'defender' ? 'Defense' : 'Attack'
                      }`
                    : `${hovered.callout} · ${
                        hovered.cast.side === 'defender' ? 'Defense' : 'Attack'
                      } · Rd ${hovered.cast.round}`}
                </div>
              </div>
            )}
          </div>

          {counterRead && (
            <div className="counter-box">
              <div className="counter-head">
                <span className="counter-tag">
                  <Zap size={12} /> {counterRead.tag}
                </span>
                <strong>{counterRead.headline}</strong>
              </div>
              <p>{counterRead.action}</p>
            </div>
          )}

          <div className="method-note">
            <Info size={14} style={{ flexShrink: 0, marginTop: 2 }} />
            <span>
              <strong>Observed vs. Inferred:</strong> Agent teardrop positions and facing
              pointers are observed directly from GRID 3D ability supplements. Smoke spheres
              and utility chips are projected slightly ahead along the aim vector for visual
              clarity.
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
              Click any zone to auto-zoom straight into that choke point
            </div>
            <div className="sector-list">
              {calloutStats.map((s, idx) => {
                const isFocused = focusedZone === s.zone;
                return (
                  <button
                    key={s.zone}
                    type="button"
                    className={`callout-row-btn ${isFocused ? 'focused' : ''}`}
                    onClick={() => focusOnCallout(s)}
                  >
                    <div className="sector-meta">
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                        <strong style={{ color: idx === 0 ? '#64e2c8' : '#8a94a8' }}>
                          #{idx + 1}
                        </strong>
                        <span>{s.zone}</span>
                        <Crosshair size={11} className="callout-zoom-icon" />
                      </span>
                      <strong>
                        {s.pct}% <small>({s.count})</small>
                      </strong>
                    </div>
                    <div className="sector-bar-track">
                      <div className="sector-bar-fill" style={{ width: `${s.pct}%` }} />
                    </div>
                  </button>
                );
              })}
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
                          setSelectedPlayer('ALL');
                          setSelectedAgent('ALL');
                          setSelectedAbility('ALL');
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
