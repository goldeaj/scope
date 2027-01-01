import { useEffect, useMemo, useState } from 'react';
import {
  ArrowUpRight,
  Crosshair,
  FileText,
  Flame,
  Map as MapIcon,
  Shield,
  TrendingUp,
} from 'lucide-react';
import type {
  AbilityCast,
  NavTab,
  OperatorRound,
  ScopeGame,
} from '../types/scope';
import {
  fetchValorantMaps,
  type ValorantMapMeta,
} from '../utils/valorantMaps';
import {
  fetchValorantAgents,
  getAbilityIcon,
  getAgentIcon,
  type ValorantAgentAssets,
} from '../utils/valorantAssets';

interface OverviewDashboardProps {
  games: ScopeGame[];
  casts: AbilityCast[];
  opRounds: OperatorRound[];
  selectedTeam: string;
  onSelectMap: (map: string) => void;
  onNavigate: (tab: NavTab) => void;
}

function formatLabel(slug: string): string {
  return slug
    .split('-')
    .map((w) => (w ? w[0].toUpperCase() + w.slice(1) : ''))
    .join(' ');
}

function getGameResultForTeam(
  g: ScopeGame,
  team: string
): 'W' | 'L' | null {
  if (team === 'ALL') return null;
  if (g.team1_name === team) {
    if (g.winner_team_id) return g.winner_team_id === g.team1_id ? 'W' : 'L';
    return g.team1_score > g.team2_score ? 'W' : 'L';
  }
  if (g.team2_name === team) {
    if (g.winner_team_id) return g.winner_team_id === g.team2_id ? 'W' : 'L';
    return g.team2_score > g.team1_score ? 'W' : 'L';
  }
  return null;
}

export default function OverviewDashboard({
  games,
  casts,
  opRounds,
  selectedTeam,
  onSelectMap,
  onNavigate,
}: OverviewDashboardProps) {
  const [valMaps, setValMaps] = useState<Record<string, ValorantMapMeta>>({});
  const [valAgents, setValAgents] = useState<Record<string, ValorantAgentAssets>>({});

  useEffect(() => {
    fetchValorantMaps().then(setValMaps);
    fetchValorantAgents().then(setValAgents);
  }, []);

  // Overall W-L record when a specific team is selected
  const record = useMemo(() => {
    if (selectedTeam === 'ALL') return null;
    let wins = 0;
    let losses = 0;
    for (const g of games) {
      const res = getGameResultForTeam(g, selectedTeam);
      if (res === 'W') wins += 1;
      else if (res === 'L') losses += 1;
    }
    const total = wins + losses;
    return {
      wins,
      losses,
      winRate: total > 0 ? Math.round((wins / total) * 100) : 0,
    };
  }, [games, selectedTeam]);

  // Map Pool summary cards
  const mapPool = useMemo(() => {
    const mapStats = new Map<
      string,
      { map: string; games: number; wins: number; losses: number; casts: number; ops: number }
    >();

    for (const g of games) {
      const cur = mapStats.get(g.map) ?? {
        map: g.map,
        games: 0,
        wins: 0,
        losses: 0,
        casts: 0,
        ops: 0,
      };
      cur.games += 1;
      const res = getGameResultForTeam(g, selectedTeam);
      if (res === 'W') cur.wins += 1;
      else if (res === 'L') cur.losses += 1;
      mapStats.set(g.map, cur);
    }

    for (const c of casts) {
      const cur = mapStats.get(c.map);
      if (cur) cur.casts += 1;
    }

    for (const o of opRounds) {
      const cur = mapStats.get(o.map);
      if (cur) cur.ops += 1;
    }

    return Array.from(mapStats.values())
      .sort((a, b) => b.games - a.games || b.casts - a.casts)
      .slice(0, 8);
  }, [games, casts, opRounds, selectedTeam]);

  // Top abilities with primary agent so we can render official icons
  const topAbilities = useMemo(() => {
    const counts = new Map<
      string,
      { ability: string; count: number; agents: Map<string, number> }
    >();

    for (const c of casts) {
      let entry = counts.get(c.ability);
      if (!entry) {
        entry = { ability: c.ability, count: 0, agents: new Map() };
        counts.set(c.ability, entry);
      }
      entry.count += 1;
      entry.agents.set(c.agent, (entry.agents.get(c.agent) ?? 0) + 1);
    }

    const sorted = Array.from(counts.values())
      .map((e) => {
        const topAgent =
          Array.from(e.agents.entries()).sort((a, b) => b[1] - a[1])[0]?.[0] ?? '';
        return {
          ability: e.ability,
          agent: topAgent,
          count: e.count,
        };
      })
      .sort((a, b) => b.count - a.count)
      .slice(0, 8);

    const maxCount = sorted[0]?.count ?? 1;
    return sorted.map((item) => ({
      ...item,
      barPct: Math.max(8, Math.round((item.count / maxCount) * 100)),
      sharePct:
        casts.length > 0 ? Math.round((item.count / casts.length) * 100) : 0,
    }));
  }, [casts]);

  const opWinRate = useMemo(() => {
    const decided = opRounds.filter((o) => o.round_won !== null);
    if (decided.length === 0) return null;
    const wins = decided.filter((o) => o.round_won).length;
    return Math.round((wins / decided.length) * 100);
  }, [opRounds]);

  const opDefPct = useMemo(() => {
    if (opRounds.length === 0) return 0;
    const def = opRounds.filter((o) => o.side === 'defender').length;
    return Math.round((def / opRounds.length) * 100);
  }, [opRounds]);

  const highRatePct = useMemo(() => {
    if (casts.length === 0) return 0;
    const hz5 = casts.filter((c) => c.rate_hz === 5).length;
    return Math.round((hz5 / casts.length) * 100);
  }, [casts]);

  const heroMapMeta = mapPool[0]
    ? valMaps[mapPool[0].map.toLowerCase()] ?? null
    : null;

  const openMapInUtility = (mapSlug: string) => {
    onSelectMap(mapSlug);
    onNavigate('utility');
  };

  const TEAM_LOGO_URLS: Record<string, string> = {
    "100 thieves": "https://thumb.wikimedia.org/wikipedia/commons/thumb/1/16/100_Thieves_logo.svg/1280px-100_Thieves_logo.svg.png?utm_source=en.wikipedia.org&utm_campaign=index&utm_content=thumbnail",
    "2game esports": "https://images-platform.99static.com/Otf-rXqrVP6XEF0YyaFSWiqGRUs=/0x0:1500x1500/500x500/top/smart/99designs-contests-attachments/148/148179/attachment_148179867",
    "cloud9": "https://thumb.wikimedia.org/wikipedia/commons/thumb/f/f7/Cloud9_logo_c._2023.svg/960px-Cloud9_logo_c._2023.svg.png?utm_source=commons.wikimedia.org&utm_campaign=index&utm_content=thumbnail&_=20230417234659",
    "cloud9 gc": "https://thumb.wikimedia.org/wikipedia/commons/thumb/f/f7/Cloud9_logo_c._2023.svg/960px-Cloud9_logo_c._2023.svg.png?utm_source=commons.wikimedia.org&utm_campaign=index&utm_content=thumbnail&_=20230417234659",
    "evil geniuses": "https://liquipedia.net/commons/images/7/74/Evil_Geniuses_2020_darkmode.png",
    "furia": "https://images.seeklogo.com/logo-png/42/2/furia-esports-logo-png_seeklogo-428783.png",
    "flyquest red": "https://distribution.faceit-cdn.net/images/0d6ba292-9c9d-4c06-b028-081c36761ec7.jpeg",
    "g2 esports": "https://g2esports.com/cdn/shop/files/G2-Esports-2020-Logo_87bf0678-e67f-4834-8b09-e56137ffaa80.png?v=1641913940",
    "mibr (1)": "https://mb.cision.com/Public/16839/3053270/b8bac933fea1ae80_800x800ar.png",
    "nrg": "https://nrg.gg/cdn/shop/files/NRG_logo.jpg?v=1789524736",
    "sentinels": "https://yt3.googleusercontent.com/0ALEe5LQfg9m6dR7zoip3eCtHY6Ffqx1XmKVUoRD2p9EzhF7nD_yGPhk6ClfwhTaogj8upSr=s176-c-k-c0x00ffffff-no-rj-mo",
    "sen otters": "https://liquipedia.net/commons/images/thumb/5/50/SEN_Otters_allmode.png/600px-SEN_Otters_allmode.png",
  };

  const teamBadge = (name: string, alignRight = false) => {
    const clean = (name || "TM").trim();
    const key = clean.toLowerCase();
    const remoteUrl = TEAM_LOGO_URLS[key];
    const parts = clean.split(/\s+/).filter(Boolean);
    const code = (parts.length > 1 ? parts[0][0] + parts[1][0] : clean.slice(0, 2)).toUpperCase();
    let hash = 0;
    for (let i = 0; i < clean.length; i++) hash = (hash * 31 + clean.charCodeAt(i)) >>> 0;
    const palette = ["#38bdf8", "#64e2c8", "#a78bfa", "#f59e0b", "#fb7185", "#34d399"];
    const accent = palette[hash % palette.length];
    return (
      <span
        style={{
          display: "inline-flex",
          alignItems: "center",
          gap: 6,
          flexDirection: alignRight ? "row-reverse" : "row",
        }}
      >
        {remoteUrl && (
          <img
            src={remoteUrl}
            alt={`${clean} logo`}
            width={26}
            height={26}
            referrerPolicy="no-referrer"
            style={{ width: 26, height: 26, objectFit: "contain", borderRadius: 6, flexShrink: 0 }}
            onError={(e) => {
              const img = e.currentTarget;
              img.style.display = "none";
              const next = img.nextElementSibling as HTMLElement | null;
              if (next) next.style.display = "inline-flex";
            }}
          />
        )}
        <span
          aria-hidden="true"
          style={{
            display: remoteUrl ? "none" : "inline-flex",
            width: 26,
            height: 26,
            borderRadius: 7,
            alignItems: "center",
            justifyContent: "center",
            background: "rgba(255,255,255,0.06)",
            border: `1px solid ${accent}`,
            color: accent,
            fontSize: 11,
            fontWeight: 800,
            flexShrink: 0,
          }}
        >
          {code}
        </span>
      </span>
    );
  };

  const readyReadsSeries = useMemo(() => {
    const bySeries: Record<string, {
      series_id: string;
      date: string;
      event: string;
      team1_name: string;
      team2_name: string;
      maps: { game_id: string; map: string; team1_score: number; team2_score: number }[];
    }> = {};
    for (const g of games) {
      if (!bySeries[g.series_id]) {
        bySeries[g.series_id] = {
          series_id: g.series_id,
          date: g.date,
          event: g.event,
          team1_name: g.team1_name,
          team2_name: g.team2_name,
          maps: [],
        };
      }
      bySeries[g.series_id].maps.push({
        game_id: g.game_id,
        map: g.map,
        team1_score: g.team1_score,
        team2_score: g.team2_score,
      });
    }
    return Object.values(bySeries)
      .sort((a, b) => (b.date || "").localeCompare(a.date || ""))
      .slice(0, 6);
  }, [games]);

  const highSignalPresets = useMemo(() => {
    const mapStats: Record<string, { map: string; casts: number; opRounds: number; games: number }> = {};
    for (const g of games) {
      if (!mapStats[g.map]) mapStats[g.map] = { map: g.map, casts: 0, opRounds: 0, games: 0 };
      mapStats[g.map].games += 1;
    }
    for (const c of casts) {
      if (!mapStats[c.map]) mapStats[c.map] = { map: c.map, casts: 0, opRounds: 0, games: 0 };
      mapStats[c.map].casts += 1;
    }
    for (const o of opRounds) {
      if (!mapStats[o.map]) mapStats[o.map] = { map: o.map, casts: 0, opRounds: 0, games: 0 };
      mapStats[o.map].opRounds += 1;
    }
    return Object.values(mapStats)
      .sort((a, b) => (b.casts + b.opRounds * 12) - (a.casts + a.opRounds * 12))
      .slice(0, 3);
  }, [games, casts, opRounds]);

  return (
    <div className="overview-layout">
      {/* SCOPE_READY_READS_TABLE */}
      <div className="card" style={{ marginBottom: 18, padding: "18px 22px" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", marginBottom: 14 }}>
          <div className="card-title" style={{ fontSize: 17, fontWeight: 700, letterSpacing: "-0.02em" }}>
            Read already
          </div>
          <span style={{ fontSize: 11.5, color: "#94a3b8" }}>
            Click any map score to open Utility Intelligence
          </span>
        </div>

        <div style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
            <thead>
              <tr style={{
                borderBottom: "1px solid rgba(255, 255, 255, 0.1)",
                color: "rgba(148, 163, 184, 0.85)",
                fontSize: 11,
                textAlign: "left",
                letterSpacing: "0.04em",
              }}>
                <th style={{ padding: "8px 12px 10px 4px", fontWeight: 500, width: 110 }}>Date</th>
                <th style={{ padding: "8px 12px 10px", fontWeight: 500, width: "26%" }}>Event</th>
                <th style={{ padding: "8px 12px 10px", fontWeight: 500 }}>Match</th>
                <th style={{ padding: "8px 4px 10px 12px", fontWeight: 500, textAlign: "right", width: 170 }}>Maps</th>
              </tr>
            </thead>
            <tbody>
              {readyReadsSeries.map((ser) => (
                <tr
                  key={ser.series_id}
                  onClick={() => {
                    const firstMap = ser.maps[0]?.map;
                    if (firstMap) {
                      onSelectMap(firstMap);
                      onNavigate("utility");
                    }
                  }}
                  style={{
                    borderBottom: "1px solid rgba(255, 255, 255, 0.065)",
                    transition: "background 120ms ease",
                    cursor: "pointer",
                  }}
                  onMouseEnter={(e) => { e.currentTarget.style.background = "rgba(255, 255, 255, 0.035)"; }}
                  onMouseLeave={(e) => { e.currentTarget.style.background = "transparent"; }}
                >
                  <td style={{ padding: "14px 12px 14px 4px", color: "#cbd5e1", whiteSpace: "nowrap", fontVariantNumeric: "tabular-nums", verticalAlign: "top" }}>
                    {ser.date ? ser.date.slice(0, 10) : "—"}
                  </td>
                  <td style={{ padding: "14px 12px", color: "#cbd5e1", verticalAlign: "top" }}>
                    {ser.event || "Official GRID Series"}
                  </td>
                  <td style={{ padding: "14px 12px", verticalAlign: "top" }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                      <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
                        {teamBadge(ser.team1_name)}
                        <span style={{ fontSize: 15, fontWeight: 800, color: "#f8fafc", letterSpacing: "-0.02em" }}>
                          {ser.team1_name}
                        </span>
                      </span>
                      <span style={{ color: "#64748b", fontWeight: 500, fontSize: 12, margin: "0 2px" }}>vs</span>
                      <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
                        {teamBadge(ser.team2_name)}
                        <span style={{ fontSize: 15, fontWeight: 800, color: "#f8fafc", letterSpacing: "-0.02em" }}>
                          {ser.team2_name}
                        </span>
                      </span>
                    </div>
                    <div style={{ marginTop: 3, fontSize: 12, color: "rgba(148, 163, 184, 0.85)" }}>
                      {ser.maps.length} {ser.maps.length === 1 ? "map" : "maps"} · {ser.event || "GRID Telemetry"}
                    </div>
                  </td>
                  <td style={{ padding: "10px 4px 10px 12px", textAlign: "right", verticalAlign: "top" }}>
                    <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 4 }}>
                      {ser.maps.map((m) => (
                        <button
                          key={m.game_id}
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onSelectMap(m.map);
                            onNavigate("utility");
                          }}
                          style={{
                            background: "transparent",
                            border: "1px solid transparent",
                            borderRadius: 6,
                            padding: "2px 6px",
                            color: "#e2e8f0",
                            fontSize: 12.5,
                            fontVariantNumeric: "tabular-nums",
                            cursor: "pointer",
                            transition: "background 120ms ease, border-color 120ms ease, color 120ms ease",
                          }}
                          onMouseEnter={(e) => {
                            e.currentTarget.style.background = "rgba(100, 226, 200, 0.12)";
                            e.currentTarget.style.borderColor = "rgba(100, 226, 200, 0.35)";
                            e.currentTarget.style.color = "#64e2c8";
                          }}
                          onMouseLeave={(e) => {
                            e.currentTarget.style.background = "transparent";
                            e.currentTarget.style.borderColor = "transparent";
                            e.currentTarget.style.color = "#e2e8f0";
                          }}
                        >
                          {formatLabel(m.map)} <strong style={{ color: m.team1_score >= m.team2_score ? "#64e2c8" : "#e2e8f0" }}>{m.team1_score}</strong>–<strong style={{ color: m.team2_score > m.team1_score ? "#64e2c8" : "#e2e8f0" }}>{m.team2_score}</strong>
                        </button>
                      ))}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {highSignalPresets.length > 0 && (
        <div style={{
          display: "flex",
          alignItems: "center",
          gap: 10,
          flexWrap: "wrap",
          padding: "12px 16px",
          marginBottom: 18,
          borderRadius: 14,
          background: "rgba(13, 18, 27, 0.78)",
          border: "1px solid rgba(100, 226, 200, 0.24)",
        }}>
          <span style={{
            fontSize: 10,
            fontWeight: 700,
            letterSpacing: "0.08em",
            textTransform: "uppercase",
            color: "#64e2c8",
            marginRight: 4,
          }}>
            Quick Jump · High-Signal Maps
          </span>
          {highSignalPresets.map((preset) => (
            <button
              key={preset.map}
              type="button"
              onClick={() => {
                onSelectMap(preset.map);
                onNavigate(preset.casts >= preset.opRounds * 10 ? "utility" : "operator");
              }}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 8,
                padding: "6px 12px",
                borderRadius: 999,
                border: "1px solid rgba(255,255,255,0.12)",
                background: "rgba(255,255,255,0.04)",
                color: "#f1f5f9",
                fontSize: 12,
                fontWeight: 600,
                cursor: "pointer",
              }}
            >
              <span>{formatLabel(preset.map)}</span>
              <span style={{ fontSize: 11, color: "#94a3b8", fontWeight: 500 }}>
                {preset.casts.toLocaleString()} casts · {preset.opRounds} Op rds
              </span>
            </button>
          ))}
        </div>
      )}
      {/* Broadcast Hero Banner */}
      <div
        className="overview-hero"
        style={
          heroMapMeta?.splash
            ? { backgroundImage: `url(${heroMapMeta.splash})` }
            : undefined
        }
      >
        <div className="overview-hero-inner">
          <div className="hero-left">
            <div className="hero-eyebrow">
              <span className="evidence-dot" />
              OFFICIAL GRID TELEMETRY · LIVE SCOUTING OVERVIEW
            </div>
            <h1>
              {selectedTeam === 'ALL'
                ? 'Cloud9 Ecosystem Scouting'
                : selectedTeam}
            </h1>
            <p>
              {record
                ? `${record.wins}W – ${record.losses}L (${record.winRate}% map win rate) across ${games.length} valid maps · ${casts.length.toLocaleString()} observed utility casts.`
                : `${games.length} valid GRID maps analyzed across ${mapPool.length} active maps · ${casts.length.toLocaleString()} observed utility casts.`}
            </p>
          </div>

          <div className="hero-actions">
            <button
              className="primary-btn"
              onClick={() => onNavigate('utility')}
            >
              <Flame size={15} /> Utility Map
            </button>
            <button
              className="secondary-btn"
              onClick={() => onNavigate('operator')}
            >
              <Crosshair size={15} /> Operator Profile
            </button>
            <button
              className="secondary-btn"
              onClick={() => onNavigate('prep')}
            >
              <FileText size={15} /> Match Prep
            </button>
          </div>
        </div>
      </div>

      {/* KPI Cards */}
      <section className="kpi-grid">
        <div className="card kpi-card">
          <div className="kpi-head">
            <span className="kpi-label">Maps Analyzed</span>
            <span className="kpi-icon blue">
              <MapIcon size={15} />
            </span>
          </div>
          <div className="kpi-value">{games.length}</div>
          <div className="kpi-sub">
            {record
              ? `${record.wins}W – ${record.losses}L (${record.winRate}% Win Rate)`
              : `Across ${mapPool.length} maps in sample`}
          </div>
        </div>

        <div className="card kpi-card">
          <div className="kpi-head">
            <span className="kpi-label">Observed Casts</span>
            <span className="kpi-icon green">
              <Flame size={15} />
            </span>
          </div>
          <div className="kpi-value">{casts.length.toLocaleString()}</div>
          <div className="kpi-sub">
            {highRatePct}% at 5 Hz precision (200 ms)
          </div>
        </div>

        <div className="card kpi-card">
          <div className="kpi-head">
            <span className="kpi-label">Operator Rounds</span>
            <span className="kpi-icon amber">
              <Crosshair size={15} />
            </span>
          </div>
          <div className="kpi-value">{opRounds.length}</div>
          <div className="kpi-sub">
            {opRounds.length > 0
              ? `${opDefPct}% Defense · ${100 - opDefPct}% Attack`
              : 'No Operator rounds in filter'}
          </div>
        </div>

        <div className="card kpi-card">
          <div className="kpi-head">
            <span className="kpi-label">Op Round Win Rate</span>
            <span className="kpi-icon blue">
              <TrendingUp size={15} />
            </span>
          </div>
          <div className="kpi-value">
            {opWinRate !== null ? `${opWinRate}%` : '—'}
          </div>
          <div className="kpi-sub">
            Sample: n = {opRounds.length} Op player-rounds
          </div>
        </div>
      </section>

      {/* Interactive Map Pool Grid */}
      {mapPool.length > 0 && (
        <section className="card">
          <div className="section-head">
            <div>
              <div className="card-title">Active Map Pool</div>
              <div className="card-sub" style={{ marginBottom: 0 }}>
                Click any map banner to open its tactical utility setups
              </div>
            </div>
            <span className="badge">{mapPool.length} maps</span>
          </div>

          <div className="map-pool-grid">
            {mapPool.map((m) => {
              const meta = valMaps[m.map.toLowerCase()];
              const totalDecided = m.wins + m.losses;
              const wr =
                totalDecided > 0 ? Math.round((m.wins / totalDecided) * 100) : null;
              return (
                <button
                  key={m.map}
                  type="button"
                  className="map-pool-card"
                  style={
                    meta?.listViewIcon
                      ? { backgroundImage: `url(${meta.listViewIcon})` }
                      : undefined
                  }
                  onClick={() => openMapInUtility(m.map)}
                >
                  <div className="map-pool-overlay">
                    <div className="map-pool-top">
                      <span className="map-pool-name">{formatLabel(m.map)}</span>
                      <ArrowUpRight size={15} className="map-pool-arrow" />
                    </div>
                    <div className="map-pool-stats">
                      <span className="mp-pill">
                        <strong>{m.games}</strong> {m.games === 1 ? 'map' : 'maps'}
                      </span>
                      {selectedTeam !== 'ALL' && wr !== null && (
                        <span
                          className={`mp-pill ${wr >= 50 ? 'win' : 'loss'}`}
                        >
                          {m.wins}W–{m.losses}L
                        </span>
                      )}
                      <span className="mp-pill muted">
                        {m.casts.toLocaleString()} casts
                      </span>
                      {m.ops > 0 && (
                        <span className="mp-pill muted">{m.ops} Op</span>
                      )}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* Bottom Split: Icon-Driven Top Abilities + Broadcast Match Log */}
      <section className="two-col">
        <div className="card">
          <div className="section-head">
            <div>
              <div className="card-title">Top Abilities Cast</div>
              <div className="card-sub" style={{ marginBottom: 0 }}>
                Most-used utility across current filters (n = {casts.length.toLocaleString()})
              </div>
            </div>
            <button
              className="toggle-chip"
              onClick={() => onNavigate('utility')}
            >
              Inspect Map <ArrowUpRight size={12} />
            </button>
          </div>

          <div className="ability-bars-list">
            {topAbilities.map((item, idx) => {
              const abIcon = getAbilityIcon(valAgents, item.agent, item.ability);
              const agIcon = getAgentIcon(valAgents, item.agent);
              return (
                <div key={item.ability} className="ability-bar-row">
                  <div className="ab-row-top">
                    <div className="ability-cell">
                      <span className="ability-icon-wrap">
                        {abIcon ? (
                          <img
                            src={abIcon}
                            alt={item.ability}
                            className="ability-icon"
                          />
                        ) : (
                          <Shield size={12} />
                        )}
                      </span>
                      <strong className="ab-name">
                        {formatLabel(item.ability)}
                      </strong>
                      {item.agent && (
                        <span className="agent-pill" style={{ padding: '2px 7px 2px 3px' }}>
                          {agIcon && (
                            <img
                              src={agIcon}
                              alt={item.agent}
                              className="agent-avatar"
                              style={{ width: 16, height: 16 }}
                            />
                          )}
                          {formatLabel(item.agent)}
                        </span>
                      )}
                    </div>
                    <div className="ab-count">
                      <strong>{item.count.toLocaleString()}</strong>
                      <span>({item.sharePct}%)</span>
                    </div>
                  </div>
                  <div className="sector-bar-track">
                    <div
                      className={`sector-bar-fill ${idx === 0 ? 'top-bar' : ''}`}
                      style={{ width: `${item.barPct}%` }}
                    />
                  </div>
                </div>
              );
            })}
            {topAbilities.length === 0 && (
              <div className="card-sub">No ability casts in this filter.</div>
            )}
          </div>
        </div>

        <div className="card">
          <div className="section-head">
            <div>
              <div className="card-title">Recent Maps in Sample</div>
              <div className="card-sub" style={{ marginBottom: 0 }}>
                Click any match to inspect utility on that map
              </div>
            </div>
            <span className="badge accent">Latest {Math.min(8, games.length)}</span>
          </div>

          <div className="match-list">
            {games.slice(0, 8).map((g) => {
              const meta = valMaps[g.map.toLowerCase()];
              const res = getGameResultForTeam(g, selectedTeam);
              return (
                <button
                  key={g.game_id}
                  type="button"
                  className="match-row-card"
                  onClick={() => openMapInUtility(g.map)}
                >
                  <div
                    className="match-map-thumb"
                    style={
                      meta?.listViewIcon
                        ? { backgroundImage: `url(${meta.listViewIcon})` }
                        : undefined
                    }
                  >
                    <span>{formatLabel(g.map)}</span>
                  </div>

                  <div className="match-info">
                    <div className="match-teams">
                      <span
                        className={
                          g.team1_name === selectedTeam ? 'team-highlight' : ''
                        }
                      >
                        {g.team1_name}
                      </span>
                      <span className="match-vs">vs</span>
                      <span
                        className={
                          g.team2_name === selectedTeam ? 'team-highlight' : ''
                        }
                      >
                        {g.team2_name}
                      </span>
                    </div>
                    <div className="match-meta">
                      {g.date} · Patch {g.patch}
                    </div>
                  </div>

                  <div className="match-score-box">
                    <strong className="match-score">
                      {g.team1_score}–{g.team2_score}
                    </strong>
                    {res && (
                      <span className={`res-badge ${res === 'W' ? 'win' : 'loss'}`}>
                        {res}
                      </span>
                    )}
                  </div>
                </button>
              );
            })}
            {games.length === 0 && (
              <div className="card-sub">No valid maps match this filter.</div>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
