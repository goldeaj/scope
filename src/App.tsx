import { useEffect, useMemo, useState } from 'react';
import {
  Crosshair,
  FileText,
  Filter,
  Flame,
  LayoutDashboard,
  Radar,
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
import type { NavTab, ScopeDataset } from './types/scope';
import UtilityIntelligence from './components/UtilityIntelligence';
import OperatorProfiler from './components/OperatorProfiler';
import MatchPrep from './components/MatchPrep';

function formatLabel(slug: string): string {
  return slug
    .split('-')
    .map((w) => (w ? w[0].toUpperCase() + w.slice(1) : ''))
    .join(' ');
}

export default function App() {
  const [data, setData] = useState<ScopeDataset | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<NavTab>('dashboard');

  const [selectedTeam, setSelectedTeam] = useState<string>('Cloud9 GC');
  const [selectedMap, setSelectedMap] = useState<string>('ALL');
  const [selectedSide, setSelectedSide] = useState<string>('ALL');
  const [selectedPatch, setSelectedPatch] = useState<string>('ALL');

  useEffect(() => {
    fetch('/data/scope_data.json')
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json();
      })
      .then((json: ScopeDataset) => setData(json))
      .catch((err) => setError(String(err)));
  }, []);

  const filteredGames = useMemo(() => {
    if (!data) return [];
    return data.games.filter((g) => {
      if (
        selectedTeam !== 'ALL' &&
        g.team1_name !== selectedTeam &&
        g.team2_name !== selectedTeam
      ) {
        return false;
      }
      if (selectedMap !== 'ALL' && g.map !== selectedMap) return false;
      if (selectedPatch !== 'ALL' && g.patch !== selectedPatch) return false;
      return true;
    });
  }, [data, selectedTeam, selectedMap, selectedPatch]);

  const filteredCasts = useMemo(() => {
    if (!data) return [];
    return data.ability_casts.filter((c) => {
      if (selectedTeam !== 'ALL' && c.team !== selectedTeam) return false;
      if (selectedMap !== 'ALL' && c.map !== selectedMap) return false;
      if (selectedSide !== 'ALL' && c.side !== selectedSide) return false;
      if (selectedPatch !== 'ALL' && c.patch !== selectedPatch) return false;
      return true;
    });
  }, [data, selectedTeam, selectedMap, selectedSide, selectedPatch]);

  const filteredOps = useMemo(() => {
    if (!data) return [];
    return data.operator_rounds.filter((o) => {
      if (selectedTeam !== 'ALL' && o.team !== selectedTeam) return false;
      if (selectedMap !== 'ALL' && o.map !== selectedMap) return false;
      if (selectedSide !== 'ALL' && o.side !== selectedSide) return false;
      if (selectedPatch !== 'ALL' && o.patch !== selectedPatch) return false;
      return true;
    });
  }, [data, selectedTeam, selectedMap, selectedSide, selectedPatch]);

  const topAbilities = useMemo(() => {
    const counts = new Map<string, number>();
    for (const c of filteredCasts) {
      counts.set(c.ability, (counts.get(c.ability) ?? 0) + 1);
    }
    return Array.from(counts.entries())
      .map(([ability, count]) => ({
        ability: formatLabel(ability),
        count,
      }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 8);
  }, [filteredCasts]);

  const opWinRate = useMemo(() => {
    const decided = filteredOps.filter((o) => o.round_won !== null);
    if (decided.length === 0) return null;
    const wins = decided.filter((o) => o.round_won).length;
    return Math.round((wins / decided.length) * 100);
  }, [filteredOps]);

  const highRatePct = useMemo(() => {
    if (filteredCasts.length === 0) return 0;
    const hz5 = filteredCasts.filter((c) => c.rate_hz === 5).length;
    return Math.round((hz5 / filteredCasts.length) * 100);
  }, [filteredCasts]);

  if (error) {
    return (
      <div className="center-screen">
        <div>Failed to load GRID dataset: {error}</div>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="center-screen">
        <div>Loading SCOPE tactical dataset...</div>
      </div>
    );
  }

  const navItems: { id: NavTab; label: string; icon: typeof LayoutDashboard }[] = [
    { id: 'dashboard', label: 'Overview', icon: LayoutDashboard },
    { id: 'utility', label: 'Utility Intelligence', icon: Flame },
    { id: 'operator', label: 'Operator Profiler', icon: Crosshair },
    { id: 'prep', label: 'Match Prep', icon: FileText },
  ];

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-mark">
            <Radar size={18} />
          </div>
          <div>
            <div className="brand-title">SCOPE</div>
            <div className="brand-sub">Cloud9 Tactical Scouting</div>
          </div>
        </div>

        <nav className="nav-list">
          {navItems.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                className={`nav-btn ${activeTab === item.id ? 'active' : ''}`}
                onClick={() => setActiveTab(item.id)}
              >
                <Icon size={16} />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="sidebar-footer">
          <strong>Official GRID Data</strong>
          {data.meta.series_count} series · {data.meta.games_count} valid maps
          <br />
          Cast positions are observed; landing zones are inferred.
        </div>
      </aside>

      <div className="main-area">
        <header className="topbar">
          <div className="filter-group">
            <span className="filter-label">
              <Filter size={14} /> Filters
            </span>

            <select
              className="select-input"
              value={selectedTeam}
              onChange={(e) => setSelectedTeam(e.target.value)}
            >
              <option value="ALL">All Teams ({data.meta.teams.length})</option>
              {data.meta.teams.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>

            <select
              className="select-input"
              value={selectedMap}
              onChange={(e) => setSelectedMap(e.target.value)}
            >
              <option value="ALL">All Maps ({data.meta.maps.length})</option>
              {data.meta.maps.map((m) => (
                <option key={m} value={m}>
                  {formatLabel(m)}
                </option>
              ))}
            </select>

            <select
              className="select-input"
              value={selectedSide}
              onChange={(e) => setSelectedSide(e.target.value)}
            >
              <option value="ALL">Both Sides</option>
              <option value="attacker">Attack</option>
              <option value="defender">Defense</option>
            </select>

            <select
              className="select-input"
              value={selectedPatch}
              onChange={(e) => setSelectedPatch(e.target.value)}
            >
              <option value="ALL">All Patches</option>
              {data.meta.patches.map((p) => (
                <option key={p} value={p}>
                  Patch {p}
                </option>
              ))}
            </select>
          </div>

          <div className="evidence-pill">
            <span className="evidence-dot" />
            <span>
              <strong>{filteredGames.length}</strong> maps
            </span>
            <span>·</span>
            <span>
              <strong>{filteredCasts.length.toLocaleString()}</strong> casts
            </span>
            <span>·</span>
            <span>
              <strong>{filteredOps.length}</strong> Op rounds
            </span>
          </div>
        </header>

        <main className="content">
          {activeTab === 'dashboard' && (
            <>
              <div className="page-header">
                <h1>
                  {selectedTeam === 'ALL' ? 'All Cloud9 Ecosystem Teams' : selectedTeam}
                </h1>
                <p>
                  Live tactical telemetry extracted from official GRID feeds and
                  3D ability spatial supplements.
                </p>
              </div>

              <section className="kpi-grid">
                <div className="card">
                  <div className="kpi-label">Maps Analyzed</div>
                  <div className="kpi-value">{filteredGames.length}</div>
                  <div className="kpi-sub">Valid GRID games in current filter</div>
                </div>

                <div className="card">
                  <div className="kpi-label">Observed Ability Casts</div>
                  <div className="kpi-value">
                    {filteredCasts.length.toLocaleString()}
                  </div>
                  <div className="kpi-sub">
                    {highRatePct}% at 5 Hz precision (200 ms)
                  </div>
                </div>

                <div className="card">
                  <div className="kpi-label">Operator Rounds</div>
                  <div className="kpi-value">{filteredOps.length}</div>
                  <div className="kpi-sub">Equipped at freeze-time end</div>
                </div>

                <div className="card">
                  <div className="kpi-label">Operator Round Win Rate</div>
                  <div className="kpi-value">
                    {opWinRate !== null ? `${opWinRate}%` : '—'}
                  </div>
                  <div className="kpi-sub">
                    Sample: n = {filteredOps.length} Op player-rounds
                  </div>
                </div>
              </section>

              <section className="two-col">
                <div className="card">
                  <div className="card-title">Top Abilities Cast</div>
                  <div className="card-sub">
                    Observed in-round casts (n = {filteredCasts.length.toLocaleString()})
                  </div>
                  <div style={{ width: '100%', height: 280 }}>
                    <ResponsiveContainer>
                      <BarChart
                        data={topAbilities}
                        layout="vertical"
                        margin={{ top: 4, right: 20, left: 24, bottom: 4 }}
                      >
                        <XAxis type="number" stroke="#8b95a7" fontSize={11} />
                        <YAxis
                          type="category"
                          dataKey="ability"
                          stroke="#eef2f8"
                          fontSize={12}
                          width={120}
                        />
                        <Tooltip
                          contentStyle={{
                            background: '#161a22',
                            border: '1px solid #252c3a',
                            borderRadius: 8,
                            color: '#eef2f8',
                          }}
                        />
                        <Bar dataKey="count" radius={[0, 6, 6, 0]}>
                          {topAbilities.map((_, idx) => (
                            <Cell
                              key={idx}
                              fill={idx === 0 ? '#3998ff' : '#2a5f9e'}
                            />
                          ))}
                        </Bar>
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                <div className="card">
                  <div className="card-title">Recent Maps in Sample</div>
                  <div className="card-sub">
                    Showing up to 8 maps matching your current filters
                  </div>
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Date</th>
                        <th>Map</th>
                        <th>Matchup</th>
                        <th>Score</th>
                        <th>Patch</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredGames.slice(0, 8).map((g) => (
                        <tr key={g.game_id}>
                          <td>{g.date}</td>
                          <td>
                            <span className="badge accent">{g.map}</span>
                          </td>
                          <td>
                            {g.team1_name} vs {g.team2_name}
                          </td>
                          <td>
                            <strong>
                              {g.team1_score}–{g.team2_score}
                            </strong>
                          </td>
                          <td>
                            <span className="badge">{g.patch}</span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            </>
          )}

          {activeTab === 'utility' && (
            <UtilityIntelligence
              casts={filteredCasts}
              mapBounds={data.map_bounds}
              selectedTeam={selectedTeam}
              selectedMap={selectedMap}
              onSelectMap={setSelectedMap}
            />
          )}

          {activeTab === 'operator' && (
            <OperatorProfiler
              opRounds={filteredOps}
              roundTotals={data.round_totals}
              mapBounds={data.map_bounds}
              selectedTeam={selectedTeam}
              selectedMap={selectedMap}
              selectedSide={selectedSide}
              selectedPatch={selectedPatch}
              onSelectMap={setSelectedMap}
            />
          )}

          {activeTab === 'prep' && (
            <MatchPrep
              allGames={data.games}
              allCasts={data.ability_casts}
              allOps={data.operator_rounds}
              roundTotals={data.round_totals}
              mapBounds={data.map_bounds}
              selectedTeam={selectedTeam}
              selectedMap={selectedMap}
              selectedSide={selectedSide}
              selectedPatch={selectedPatch}
            />
          )}
        </main>
      </div>
    </div>
  );
}
