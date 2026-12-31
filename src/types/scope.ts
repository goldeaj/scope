export interface MapBounds {
  min: { x: number; y: number };
  max: { x: number; y: number };
}

export interface ScopeGame {
  game_id: string;
  series_id: string;
  event: string;
  date: string;
  map: string;
  patch: string;
  team1_id: string;
  team1_name: string;
  team1_score: number;
  team2_id: string;
  team2_name: string;
  team2_score: number;
  winner_team_id: string;
}

export interface RoundTotal {
  team: string;
  map: string;
  side: string;
  rounds: number;
}

export interface OperatorRound {
  series_id: string;
  game_id: string;
  map: string;
  patch: string;
  round: number;
  team: string;
  player: string;
  agent: string;
  side: string;
  loadout_value: number;
  money_left: number;
  x: number | null;
  y: number | null;
  round_won: boolean | null;
}

export interface AbilityCast {
  series_id: string;
  game_id: string;
  map: string;
  patch: string;
  round: number;
  team: string;
  player: string;
  agent: string;
  side: string;
  ability: string;
  slot: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
  quality: string;
  rate_hz: number;
}

export interface ScopeDataset {
  meta: {
    series_count: number;
    games_count: number;
    casts_count: number;
    operator_rounds_count: number;
    maps: string[];
    teams: string[];
    patches: string[];
  };
  map_bounds: Record<string, MapBounds>;
  games: ScopeGame[];
  round_totals: RoundTotal[];
  operator_rounds: OperatorRound[];
  ability_casts: AbilityCast[];
}

export type NavTab = 'dashboard' | 'utility' | 'operator' | 'prep';
