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

  return (
    <div className="overview-layout">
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
