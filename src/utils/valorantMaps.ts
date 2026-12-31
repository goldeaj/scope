import type { MapBounds } from '../types/scope';

export interface ValorantMapCallout {
  regionName: string;
  superRegionName: string;
  location: { x: number; y: number };
}

export interface ValorantMapMeta {
  name: string;
  displayIcon: string;
  xMultiplier: number;
  yMultiplier: number;
  xScalarToAdd: number;
  yScalarToAdd: number;
  callouts: ValorantMapCallout[];
}

let cachedPromise: Promise<Record<string, ValorantMapMeta>> | null = null;
const imageCache = new Map<string, HTMLImageElement>();

export function fetchValorantMaps(): Promise<Record<string, ValorantMapMeta>> {
  if (!cachedPromise) {
    cachedPromise = fetch('https://valorant-api.com/v1/maps')
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json();
      })
      .then((json: { data?: Array<Record<string, unknown>> }) => {
        const lookup: Record<string, ValorantMapMeta> = {};
        for (const item of json.data ?? []) {
          const displayName = String(item.displayName ?? '').trim().toLowerCase();
          const displayIcon = item.displayIcon ? String(item.displayIcon) : '';
          const xMultiplier = Number(item.xMultiplier ?? 0);
          const yMultiplier = Number(item.yMultiplier ?? 0);
          const xScalarToAdd = Number(item.xScalarToAdd ?? 0);
          const yScalarToAdd = Number(item.yScalarToAdd ?? 0);

          if (!displayName || !displayIcon || xMultiplier === 0 || yMultiplier === 0) {
            continue;
          }

          const rawCallouts = Array.isArray(item.callouts) ? item.callouts : [];
          const callouts: ValorantMapCallout[] = rawCallouts
            .filter((c) => c && typeof c === 'object' && (c as Record<string, unknown>).location)
            .map((c) => {
              const obj = c as Record<string, unknown>;
              const loc = obj.location as Record<string, number>;
              return {
                regionName: String(obj.regionName ?? ''),
                superRegionName: String(obj.superRegionName ?? ''),
                location: { x: Number(loc.x ?? 0), y: Number(loc.y ?? 0) },
              };
            });

          lookup[displayName] = {
            name: displayName,
            displayIcon,
            xMultiplier,
            yMultiplier,
            xScalarToAdd,
            yScalarToAdd,
            callouts,
          };
        }
        return lookup;
      })
      .catch(() => ({}));
  }
  return cachedPromise;
}

export function loadMapImage(url: string): Promise<HTMLImageElement | null> {
  const existing = imageCache.get(url);
  if (existing && existing.complete && existing.naturalWidth > 0) {
    return Promise.resolve(existing);
  }
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      imageCache.set(url, img);
      resolve(img);
    };
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

/**
 * Official Riot / valorant-api minimap coordinate transform:
 *   u = gameY * xMultiplier + xScalarToAdd   (0..1 left-to-right)
 *   v = gameX * yMultiplier + yScalarToAdd   (0..1 top-to-bottom)
 * Falls back to GRID map_bounds projection if minimap metadata is unavailable.
 */
export function makeProjector(
  size: number,
  mapMeta: ValorantMapMeta | null,
  bounds: MapBounds | undefined
) {
  if (mapMeta) {
    const pad = 12;
    const drawSize = size - pad * 2;
    const toCanvas = (x: number, y: number) => ({
      px: pad + (y * mapMeta.xMultiplier + mapMeta.xScalarToAdd) * drawSize,
      py: pad + (x * mapMeta.yMultiplier + mapMeta.yScalarToAdd) * drawSize,
    });
    const toUnitVector = (vx: number, vy: number) => {
      const du = vy * mapMeta.xMultiplier;
      const dv = vx * mapMeta.yMultiplier;
      const len = Math.hypot(du, dv) || 1;
      return { ux: du / len, uy: dv / len };
    };
    return { mode: 'minimap' as const, toCanvas, toUnitVector, pad, drawSize };
  }

  const safeBounds = bounds ?? { min: { x: -5000, y: -5000 }, max: { x: 5000, y: 5000 } };
  const pad = 40;
  const spanX = Math.max(1, safeBounds.max.x - safeBounds.min.x);
  const spanY = Math.max(1, safeBounds.max.y - safeBounds.min.y);
  const scale = (size - pad * 2) / Math.max(spanX, spanY);
  const drawW = spanX * scale;
  const drawH = spanY * scale;
  const ox = pad + (size - pad * 2 - drawW) / 2;
  const oy = pad + (size - pad * 2 - drawH) / 2;

  const toCanvas = (x: number, y: number) => ({
    px: ox + (x - safeBounds.min.x) * scale,
    py: size - (oy + (y - safeBounds.min.y) * scale),
  });
  const toUnitVector = (vx: number, vy: number) => {
    const len = Math.hypot(vx, vy) || 1;
    return { ux: vx / len, uy: -vy / len };
  };
  return { mode: 'bounds' as const, toCanvas, toUnitVector, ox, oy, drawW, drawH };
}
