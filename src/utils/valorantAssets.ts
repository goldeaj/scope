export interface ValorantAgentAssets {
  name: string;
  displayIcon: string;
  abilities: Record<string, string>;
}

let agentsPromise: Promise<Record<string, ValorantAgentAssets>> | null = null;

export function normalizeKey(raw: string): string {
  return raw.toLowerCase().replace(/[^a-z0-9]/g, '');
}

export function fetchValorantAgents(): Promise<Record<string, ValorantAgentAssets>> {
  if (!agentsPromise) {
    agentsPromise = fetch('https://valorant-api.com/v1/agents?isPlayableCharacter=true')
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json();
      })
      .then((json: { data?: Array<Record<string, unknown>> }) => {
        const lookup: Record<string, ValorantAgentAssets> = {};
        for (const item of json.data ?? []) {
          const displayName = String(item.displayName ?? '').trim();
          const displayIcon = item.displayIcon ? String(item.displayIcon) : '';
          if (!displayName || !displayIcon) continue;

          const abilities: Record<string, string> = {};
          const rawAbilities = Array.isArray(item.abilities) ? item.abilities : [];
          for (const ab of rawAbilities) {
            if (!ab || typeof ab !== 'object') continue;
            const obj = ab as Record<string, unknown>;
            const abName = String(obj.displayName ?? '').trim();
            const abIcon = obj.displayIcon ? String(obj.displayIcon) : '';
            if (abName && abIcon) {
              abilities[normalizeKey(abName)] = abIcon;
            }
          }

          lookup[normalizeKey(displayName)] = {
            name: displayName,
            displayIcon,
            abilities,
          };
        }
        return lookup;
      })
      .catch(() => ({}));
  }
  return agentsPromise;
}

export function getAgentIcon(
  agents: Record<string, ValorantAgentAssets>,
  agentSlug: string
): string | null {
  return agents[normalizeKey(agentSlug)]?.displayIcon ?? null;
}

export function getAbilityIcon(
  agents: Record<string, ValorantAgentAssets>,
  agentSlug: string,
  abilitySlug: string
): string | null {
  const agent = agents[normalizeKey(agentSlug)];
  if (!agent) return null;
  const target = normalizeKey(abilitySlug);
  if (agent.abilities[target]) return agent.abilities[target];
  // Fallback partial match for slight naming differences
  for (const [k, url] of Object.entries(agent.abilities)) {
    if (k.includes(target) || target.includes(k)) return url;
  }
  return null;
}
