import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Copy,
  Crosshair,
  Flame,
  ShieldCheck,
  Sparkles,
  Swords,
} from 'lucide-react';
import type {
  AbilityCast,
  MapBounds,
  OperatorRound,
  RoundTotal,
  ScopeGame,
} from '../types/scope';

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

interface InsightCard {
  id: string;
  category: 'utility' | 'operator' | 'map' | 'quality';
  severity: 'high' | 'medium' | 'info';
  title: string;
  detail: string;
  action: string;
  evidence: string;
}

const SECTOR_NAMES = [
  ['North-West', 'North-Mid', 'North-East'],
  ['West', 'Center', 'East'],
  ['South-West', 'South-Mid', 'South-East'],
];

function formatLabel(slug: string): string {
  return slug
    .split('-')
    .map((w) => (w ? w[0].toUpperCase() + w.slice(1) : ''))
    .join(' ');
}

function summarizeTeam(
  team: string,
  games: ScopeGame[],
  casts: AbilityCast[],
  ops: OperatorRound[],
  roundTotals: RoundTotal[],
  selectedMap: string,
  selectedSide: string,
  selectedPatch: string
) {
  const tGames = games.filter((g) => {
    if (team !== 'ALL' && g.team1_name !== team && g.team2_name !== team) return false;
    if (selectedMap !== 'ALL' && g.map !== selectedMap) return false;
    if (selectedPatch !== 'ALL' && g.patch !== selectedPatch) return false;
    return true;
  });

  const tCasts = casts.filter((c) => {
    if (team !== 'ALL' && c.team !== team) return false;
    if (selectedMap !== 'ALL' && c.map !== selectedMap) return false;
    if (selectedSide !== 'ALL' && c.side !== selectedSide) return false;
    if (selectedPatch !== 'ALL' && c.patch !== selectedPatch) return false;
    return true;
  });

  const tOps = ops.filter((o) => {
    if (team !== 'ALL' && o.team !== team) return false;
    if (selectedMap !== 'ALL' && o.map !== selectedMap) return false;
    if (selectedSide !== 'ALL' && o.side !== selectedSide) return false;
    if (selectedPatch !== 'ALL' && o.patch !== selectedPatch) return false;
    return true;
  });

  const totalRounds = roundTotals
    .filter((r) => {
      if (team !== 'ALL' && r.team !== team) return false;
      if (selectedMap !== 'ALL' && r.map !== selectedMap) return false;
      if (selectedSide !== 'ALL' && r.side !== selectedSide) return false;
      return true;
    })
    .reduce((sum, r) => sum + r.rounds, 0);

  let mapWins = 0;
  for (const g of tGames) {
    if (team === 'ALL') break;
    const isT1 = g.team1_name === team;
    const teamId = isT1 ? g.team1_id : g.team2_id;
    if (g.winner_team_id && g.winner_team_id === teamId) mapWins += 1;
  }

  const decidedOps = tOps.filter((o) => o.round_won !== null);
  const opWinRate =
    decidedOps.length > 0
      ? Math.round(
          (decidedOps.filter((o) => o.round_won).length / decidedOps.length) * 100
        )
      : null;

  const uniqueOpRounds = new Set(tOps.map((o) => `${o.game_id}|${o.round}|${o.team}`)).size;
  const opRate =
    selectedPatch === 'ALL' && totalRounds > 0
      ? Math.round((uniqueOpRounds / totalRounds) * 100)
      : null;

  const castsPerMap = tGames.length > 0 ? Math.round(tCasts.length / tGames.length) : 0;

  return {
    team,
    maps: tGames.length,
    mapWins,
    mapWinRate:
      team !== 'ALL' && tGames.length > 0
        ? Math.round((mapWins / tGames.length) * 100)
        : null,
    casts: tCasts,
    ops: tOps,
    games: tGames,
    opWinRate,
    opRate,
    castsPerMap,
  };
}

export default function MatchPrep({
  allGames,
  allCasts,
  allOps,
  roundTotals,
  mapBounds,
  selectedTeam,
  selectedMap,
  selectedSide,
  selectedPatch,
}: MatchPrepProps) {
  const [benchmarkTeam, setBenchmarkTeam] = useState<'Cloud9 GC' | 'Cloud9'>(
    selectedTeam === 'Cloud9 GC' ? 'Cloud9' : 'Cloud9 GC'
  );

  useEffect(() => {
    if (selectedTeam === 'Cloud9 GC') {
      setBenchmarkTeam('Cloud9');
    } else if (selectedTeam === 'Cloud9') {
      setBenchmarkTeam('Cloud9 GC');
    }
  }, [selectedTeam]);
  const [copied, setCopied] = useState(false);

  const target = useMemo(
    () =>
      summarizeTeam(
        selectedTeam,
        allGames,
        allCasts,
        allOps,
        roundTotals,
        selectedMap,
        selectedSide,
        selectedPatch
      ),
    [
      selectedTeam,
      allGames,
      allCasts,
      allOps,
      roundTotals,
      selectedMap,
      selectedSide,
      selectedPatch,
    ]
  );

  const benchmark = useMemo(
    () =>
      summarizeTeam(
        benchmarkTeam,
        allGames,
        allCasts,
        allOps,
        roundTotals,
        selectedMap,
        selectedSide,
        selectedPatch
      ),
    [
      benchmarkTeam,
      allGames,
      allCasts,
      allOps,
      roundTotals,
      selectedMap,
      selectedSide,
      selectedPatch,
    ]
  );

  // Rule-based tactical insights computed strictly from filtered GRID data
  const insights = useMemo<InsightCard[]>(() => {
    const cards: InsightCard[] = [];
    const teamLabel = selectedTeam === 'ALL' ? 'Selected Ecosystem' : selectedTeam;

    // 1. Top Utility Pattern + Spatial Hotspot
    if (target.casts.length > 0) {
      const comboCounts = new Map<
        string,
        { player: string; agent: string; ability: string; map: string; casts: AbilityCast[] }
      >();

      for (const c of target.casts) {
        const key = `${c.player}|${c.agent}|${c.ability}|${c.map}`;
        const existing = comboCounts.get(key);
        if (existing) {
          existing.casts.push(c);
        } else {
          comboCounts.set(key, {
            player: c.player,
            agent: c.agent,
            ability: c.ability,
            map: c.map,
            casts: [c],
          });
        }
      }

      const topCombo = Array.from(comboCounts.values()).sort(
        (a, b) => b.casts.length - a.casts.length
      )[0];

      if (topCombo) {
        const bounds = mapBounds[topCombo.map];
        let hotspotText = '';
        if (bounds) {
          const width = Math.max(1, bounds.max.x - bounds.min.x);
          const height = Math.max(1, bounds.max.y - bounds.min.y);
          const sectorMap = new Map<string, number>();
          for (const c of topCombo.casts) {
            const nx = Math.min(0.999, Math.max(0, (c.x - bounds.min.x) / width));
            const ny = Math.min(0.999, Math.max(0, (c.y - bounds.min.y) / height));
            const col = Math.floor(nx * 3);
            const row = 2 - Math.floor(ny * 3);
            const sec = SECTOR_NAMES[row][col];
            sectorMap.set(sec, (sectorMap.get(sec) ?? 0) + 1);
          }
          const topSec = Array.from(sectorMap.entries()).sort((a, b) => b[1] - a[1])[0];
          if (topSec) {
            const pct = Math.round((topSec[1] / topCombo.casts.length) * 100);
            hotspotText = ` with ${pct}% cast from the ${topSec[0]} sector`;
          }
        }

        cards.push({
          id: 'util-hotspot',
          category: 'utility',
          severity: 'high',
          title: `Signature Utility Pattern: ${topCombo.player} (${formatLabel(topCombo.agent)})`,
          detail: `${teamLabel}'s highest-volume utility cue on ${formatLabel(
            topCombo.map
          )} is ${topCombo.player}'s ${formatLabel(topCombo.ability)} (${
            topCombo.casts.length
          } casts)${hotspotText}.`,
          action: `Pre-aim or counter-util the ${formatLabel(
            topCombo.map
          )} cast zone early in the round to disrupt ${topCombo.player}'s default setup.`,
          evidence: `n = ${topCombo.casts.length} observed casts · ${formatLabel(topCombo.map)}`,
        });
      }
    }

    // 2. Operator Threat & Side Bias
    if (target.ops.length > 0) {
      const byPlayer = new Map<string, { player: string; agent: string; count: number; wins: number; decided: number }>();
      let defCount = 0;
      let atkCount = 0;

      for (const o of target.ops) {
        if (o.side === 'defender') defCount += 1;
        if (o.side === 'attacker') atkCount += 1;
        const cur = byPlayer.get(o.player) ?? {
          player: o.player,
          agent: o.agent,
          count: 0,
          wins: 0,
          decided: 0,
        };
        cur.count += 1;
        if (o.round_won !== null) {
          cur.decided += 1;
          if (o.round_won) cur.wins += 1;
        }
        byPlayer.set(o.player, cur);
      }

      const topAwper = Array.from(byPlayer.values()).sort((a, b) => b.count - a.count)[0];
      const defPct = Math.round((defCount / target.ops.length) * 100);
      const sharePct = Math.round((topAwper.count / target.ops.length) * 100);
      const winText =
        target.opWinRate !== null ? `converting ${target.opWinRate}% of Op rounds` : '';

      cards.push({
        id: 'op-threat',
        category: 'operator',
        severity: (target.opWinRate ?? 0) >= 60 ? 'high' : 'medium',
        title: `Operator Focal Point: ${topAwper.player} (${sharePct}% team share)`,
        detail: `${teamLabel} equips the Operator predominantly on ${
          defPct >= 55 ? 'Defense' : defPct <= 45 ? 'Attack' : 'both sides'
        } (${defPct}% Def / ${100 - defPct}% Atk), ${winText}. ${
          topAwper.player
        } carries ${topAwper.count} of ${target.ops.length} Op rounds (primarily ${formatLabel(
          topAwper.agent
        )}).`,
        action: `Track ${topAwper.player}'s economy on full-buy rounds (avg loadout ${Math.round(
          target.ops.reduce((s, o) => s + o.loadout_value, 0) / target.ops.length
        ).toLocaleString()} credits) and layer flash/smoke denial against their opening sightline.`,
        evidence: `n = ${target.ops.length} Op player-rounds · ${target.maps} maps`,
      });
    } else {
      cards.push({
        id: 'op-none',
        category: 'operator',
        severity: 'info',
        title: 'Low / Zero Operator Presence in Current Filter',
        detail: `No Operator rounds were recorded at freeze-time end for ${teamLabel} in this filter slice.`,
        action: 'Expect rifle-heavy defaults rather than single-lane sniper anchors.',
        evidence: `n = 0 Op rounds · ${target.maps} maps`,
      });
    }

    // 3. Map Pool Concentration
    if (target.games.length > 0) {
      const mapFreq = new Map<string, number>();
      for (const g of target.games) {
        mapFreq.set(g.map, (mapFreq.get(g.map) ?? 0) + 1);
      }
      const [topMap, topCount] = Array.from(mapFreq.entries()).sort((a, b) => b[1] - a[1])[0];
      cards.push({
        id: 'map-pool',
        category: 'map',
        severity: 'info',
        title: `Primary Sample Map: ${formatLabel(topMap)} (${topCount} maps)`,
        detail:
          target.mapWinRate !== null
            ? `${teamLabel} holds a ${target.mapWinRate}% map win rate (${target.mapWins}W–${
                target.maps - target.mapWins
              }L) across ${target.maps} valid GRID maps in this filter.`
            : `${target.maps} valid GRID maps analyzed across this scope, led by ${formatLabel(
                topMap
              )}.`,
        action: `Prioritize ${formatLabel(
          topMap
        )} anti-strat prep in Utility Intelligence where sample depth is highest.`,
        evidence: `${target.maps} valid maps · ${target.castsPerMap} casts/map avg`,
      });
    }

    // 4. Data Precision & Methodology Flag
    if (target.casts.length > 0) {
      const hz5 = target.casts.filter((c) => c.rate_hz === 5).length;
      const hz5Pct = Math.round((hz5 / target.casts.length) * 100);
      cards.push({
        id: 'data-quality',
        category: 'quality',
        severity: hz5Pct < 80 ? 'medium' : 'info',
        title: `Spatial Sampling Fidelity: ${hz5Pct}% at 5 Hz`,
        detail:
          hz5Pct === 100
            ? 'All ability casts in this slice come from 5 Hz (200 ms) high-precision movement supplements.'
            : `${hz5Pct}% of casts are 5 Hz (200 ms) and ${
                100 - hz5Pct
              }% are 1 Hz VCT Americas 2025 feeds, where fast movement between samples has wider interpolation error.`,
        action:
          hz5Pct < 100
            ? 'Use the "5 Hz Only" toggle in Utility Intelligence when studying tight lineup spots.'
            : 'Cast positions and aim vectors are reliable for micro-positioning review.',
        evidence: `n = ${target.casts.length.toLocaleString()} in-grid casts`,
      });
    }

    return cards;
  }, [target, mapBounds, selectedTeam]);

  const handleCopyBrief = () => {
    const teamLabel = selectedTeam === 'ALL' ? 'All Teams' : selectedTeam;
    const lines = [
      `# SCOPE Scouting Brief — ${teamLabel}`,
      `**Scope:** Map: ${selectedMap === 'ALL' ? 'All Maps' : formatLabel(selectedMap)} | Side: ${
        selectedSide === 'ALL' ? 'Both' : selectedSide
      } | Patch: ${selectedPatch === 'ALL' ? 'All' : selectedPatch}`,
      `**Evidence:** ${target.maps} valid GRID maps · ${target.casts.length.toLocaleString()} observed casts · ${
        target.ops.length
      } Operator rounds`,
      '',
      '## Key Tactical Callouts',
      ...insights.map(
        (ins, i) =>
          `${i + 1}. **${ins.title}** (${ins.evidence})\n   - Finding: ${ins.detail}\n   - Counterplay: ${ins.action}`
      ),
      '',
      '_Generated by SCOPE using official GRID event feeds & 3D ability spatial supplements. Cast locations are observed; projected landing rays are inferred._',
    ];
    navigator.clipboard.writeText(lines.join('\n'));
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="utility-layout">
      <div className="prep-header">
        <div className="page-header">
          <h1>
            Match Prep & Insights —{' '}
            {selectedTeam === 'ALL' ? 'All Teams' : selectedTeam}
          </h1>
          <p>
            Automated, evidence-backed scouting brief computed directly from your
            active GRID filter slice.
          </p>
        </div>

        <button className="primary-btn" onClick={handleCopyBrief}>
          {copied ? <Check size={15} /> : <Copy size={15} />}
          <span>{copied ? 'Copied Brief to Clipboard' : 'Copy Scouting Brief'}</span>
        </button>
      </div>

      {/* Insight Cards Grid */}
      <section className="insights-grid">
        {insights.map((ins) => (
          <div key={ins.id} className={`card insight-card severity-${ins.severity}`}>
            <div className="insight-top">
              <span className="insight-cat">
                {ins.category === 'utility' && <Flame size={13} />}
                {ins.category === 'operator' && <Crosshair size={13} />}
                {ins.category === 'map' && <Sparkles size={13} />}
                {ins.category === 'quality' && <ShieldCheck size={13} />}
                {ins.category.toUpperCase()}
              </span>
              <span className="badge">{ins.evidence}</span>
            </div>

            <h3 className="insight-title">{ins.title}</h3>
            <p className="insight-detail">{ins.detail}</p>

            <div className="insight-action">
              <AlertTriangle size={13} style={{ flexShrink: 0, marginTop: 2 }} />
              <span>
                <strong>Coach Action:</strong> {ins.action}
              </span>
            </div>
          </div>
        ))}
      </section>

      {/* Self-Scout vs Opponent Benchmark */}
      <section className="card">
        <div className="canvas-header" style={{ marginBottom: 14 }}>
          <div>
            <div className="card-title">
              <Swords size={14} style={{ verticalAlign: -2, marginRight: 6 }} />
              Cloud9 Self-Scout Comparison
            </div>
            <div className="card-sub">
              Side-by-side comparison of{' '}
              <strong>{selectedTeam === 'ALL' ? 'All Teams' : selectedTeam}</strong>{' '}
              against Cloud9's own baseline in the same map/side/patch filter.
            </div>
          </div>

          <div className="toggle-group">
            <button
              className={`toggle-chip ${benchmarkTeam === 'Cloud9 GC' ? 'active' : ''}`}
              onClick={() => setBenchmarkTeam('Cloud9 GC')}
            >
              Benchmark: Cloud9 GC
            </button>
            <button
              className={`toggle-chip ${benchmarkTeam === 'Cloud9' ? 'active' : ''}`}
              onClick={() => setBenchmarkTeam('Cloud9')}
            >
              Benchmark: Cloud9 (VCT)
            </button>
          </div>
        </div>

        <table className="data-table">
          <thead>
            <tr>
              <th>Tactical Metric</th>
              <th>{selectedTeam === 'ALL' ? 'All Teams' : selectedTeam}</th>
              <th>{benchmark.team} (Baseline)</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>Valid Maps in Filter</td>
              <td><strong>{target.maps}</strong></td>
              <td><strong>{benchmark.maps}</strong></td>
            </tr>
            <tr>
              <td>Map Win Rate</td>
              <td>
                <strong>
                  {target.mapWinRate !== null ? `${target.mapWinRate}%` : '—'}
                </strong>
              </td>
              <td>
                <strong>
                  {benchmark.mapWinRate !== null ? `${benchmark.mapWinRate}%` : '—'}
                </strong>
              </td>
            </tr>
            <tr>
              <td>Observed Ability Casts / Map</td>
              <td><strong>{target.castsPerMap}</strong></td>
              <td><strong>{benchmark.castsPerMap}</strong></td>
            </tr>
            <tr>
              <td>Operator Rounds Equipped</td>
              <td><strong>{target.ops.length}</strong></td>
              <td><strong>{benchmark.ops.length}</strong></td>
            </tr>
            <tr>
              <td>Operator Presence Rate (% of Rounds)</td>
              <td>
                <strong>
                  {target.opRate !== null ? `${target.opRate}%` : '— (All patches only)'}
                </strong>
              </td>
              <td>
                <strong>
                  {benchmark.opRate !== null ? `${benchmark.opRate}%` : '— (All patches only)'}
                </strong>
              </td>
            </tr>
            <tr>
              <td>Operator Round Win Rate</td>
              <td>
                <strong style={{ color: '#3998ff' }}>
                  {target.opWinRate !== null ? `${target.opWinRate}%` : '—'}
                </strong>
              </td>
              <td>
                <strong style={{ color: '#2dd4a4' }}>
                  {benchmark.opWinRate !== null ? `${benchmark.opWinRate}%` : '—'}
                </strong>
              </td>
            </tr>
          </tbody>
        </table>
      </section>
    </div>
  );
}
