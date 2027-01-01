import { useEffect, useMemo, useState } from 'react';
import {
  Crosshair,
  FileText,
  Filter,
  Flame,
  LayoutDashboard,
} from 'lucide-react';
import type { NavTab, ScopeDataset } from './types/scope';
import OverviewDashboard from './components/OverviewDashboard';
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
    fetch(`${import.meta.env.BASE_URL}data/scope_data.json`)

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
          <div className="brand-mark" title="Cloud9 · SCOPE">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-label="Cloud9">
              <path
                d="M12 3a9 9 0 0 0-8.66 11.45A6.5 6.5 0 0 1 12 6.5a6.5 6.5 0 0 1 6.45 5.75A9 9 0 0 0 12 3Z"
                fill="#00AEEF"
              />
              <path
                d="M19.5 14.2a5.5 5.5 0 0 1-7.5 5.1 6.5 6.5 0 0 1-6.2-4.65A5.5 5.5 0 0 0 12 18.5a5.5 5.5 0 0 0 7.5-4.3Z"
                fill="#64E2C8"
              />
            </svg>
          </div>
          <div>
            <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
              <div className="brand-title">SCOPE</div>
              <span style={{
                fontSize: 9,
                fontWeight: 700,
                letterSpacing: "0.06em",
                textTransform: "uppercase",
                padding: "2px 6px",
                borderRadius: 999,
                background: "rgba(0, 174, 239, 0.14)",
                border: "1px solid rgba(0, 174, 239, 0.35)",
                color: "#7dd3fc",
                whiteSpace: "nowrap",
              }}>
                Cloud9 × JetBrains
              </span>
            </div>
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
          <div style={{ marginTop: 8, paddingTop: 8, borderTop: '1px solid rgba(255,255,255,0.08)', fontSize: 10, opacity: 0.72, lineHeight: 1.4 }}>
            Built with JetBrains WebStorm. SCOPE isn&apos;t endorsed by Riot Games and doesn&apos;t reflect the views or opinions of Riot Games or anyone officially involved in producing or managing Riot Games properties.
          </div>
        </div>
      </aside>

      <div className="main-area">
        <header className="topbar">
          <div className="filter-group" style={{ gap: 10, flexWrap: "wrap", alignItems: "flex-end" }}>
            <span className="filter-label" style={{ alignSelf: "center", marginRight: 2 }}>
              <Filter size={14} /> Filters
            </span>

            <label style={{ display: "flex", flexDirection: "column", gap: 3, fontSize: 10, fontWeight: 600, letterSpacing: "0.06em", textTransform: "uppercase", color: selectedTeam !== "ALL" ? "#64e2c8" : "#8b95a5" }}>
              Team
              <select
                className="select-input"
                value={selectedTeam}
                onChange={(e) => setSelectedTeam(e.target.value)}
                style={selectedTeam !== "ALL" ? { borderColor: "rgba(100, 226, 200, 0.55)" } : undefined}
              >
                <option value="ALL">All Teams ({data.meta.teams.length})</option>
                {data.meta.teams.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </label>

            <label style={{ display: "flex", flexDirection: "column", gap: 3, fontSize: 10, fontWeight: 600, letterSpacing: "0.06em", textTransform: "uppercase", color: selectedMap !== "ALL" ? "#64e2c8" : "#8b95a5" }}>
              Map
              <select
                className="select-input"
                value={selectedMap}
                onChange={(e) => setSelectedMap(e.target.value)}
                style={selectedMap !== "ALL" ? { borderColor: "rgba(100, 226, 200, 0.55)" } : undefined}
              >
                <option value="ALL">All Maps ({data.meta.maps.length})</option>
                {data.meta.maps.map((m) => (
                  <option key={m} value={m}>
                    {formatLabel(m)}
                  </option>
                ))}
              </select>
            </label>

            <label style={{ display: "flex", flexDirection: "column", gap: 3, fontSize: 10, fontWeight: 600, letterSpacing: "0.06em", textTransform: "uppercase", color: selectedSide !== "ALL" ? "#64e2c8" : "#8b95a5" }}>
              Side
              <select
                className="select-input"
                value={selectedSide}
                onChange={(e) => setSelectedSide(e.target.value)}
                style={selectedSide !== "ALL" ? { borderColor: "rgba(100, 226, 200, 0.55)" } : undefined}
              >
                <option value="ALL">Both Sides</option>
                <option value="attacker">Attack</option>
                <option value="defender">Defense</option>
              </select>
            </label>

            <label style={{ display: "flex", flexDirection: "column", gap: 3, fontSize: 10, fontWeight: 600, letterSpacing: "0.06em", textTransform: "uppercase", color: selectedPatch !== "ALL" ? "#64e2c8" : "#8b95a5" }}>
              Patch
              <select
                className="select-input"
                value={selectedPatch}
                onChange={(e) => setSelectedPatch(e.target.value)}
                style={selectedPatch !== "ALL" ? { borderColor: "rgba(100, 226, 200, 0.55)" } : undefined}
              >
                <option value="ALL">All Patches</option>
                {data.meta.patches.map((p) => (
                  <option key={p} value={p}>
                    Patch {p}
                  </option>
                ))}
              </select>
            </label>

            {(selectedTeam !== "ALL" || selectedMap !== "ALL" || selectedSide !== "ALL" || selectedPatch !== "ALL") && (
              <button
                type="button"
                onClick={() => {
                  setSelectedTeam("ALL");
                  setSelectedMap("ALL");
                  setSelectedSide("ALL");
                  setSelectedPatch("ALL");
                }}
                style={{
                  alignSelf: "flex-end",
                  padding: "6px 10px",
                  borderRadius: 6,
                  border: "1px solid rgba(255,255,255,0.14)",
                  background: "rgba(255,255,255,0.05)",
                  color: "#cbd5e1",
                  fontSize: 11,
                  fontWeight: 600,
                  cursor: "pointer",
                  height: 32,
                }}
              >
                Reset
              </button>
            )}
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
            <OverviewDashboard
              games={filteredGames}
              casts={filteredCasts}
              opRounds={filteredOps}
              selectedTeam={selectedTeam}
              onSelectMap={setSelectedMap}
              onNavigate={setActiveTab}
            />
          )}

          {activeTab === 'utility' && (
            <UtilityIntelligence
              games={filteredGames}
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
