// Mutable interior shell material registry for hot-swappable 3D world themes.
// Zero Three.js or DOM imports so unit tests can exercise palette logic in Node.

export const THEME_REFS = {
  wallMats: new Set(),
  floorMats: new Set(),
  terraceMats: new Set(),
  accentMats: new Set(),
};

function registerMat(bucket, mat) {
  if (mat && typeof mat === 'object') bucket.add(mat);
  return mat;
}

export const registerWallMat = (mat) => registerMat(THEME_REFS.wallMats, mat);
export const registerFloorMat = (mat) => registerMat(THEME_REFS.floorMats, mat);
export const registerTerraceMat = (mat) => registerMat(THEME_REFS.terraceMats, mat);
export const registerAccentMat = (mat) => registerMat(THEME_REFS.accentMats, mat);

export function allThemeMats() {
  return [
    ...THEME_REFS.wallMats,
    ...THEME_REFS.floorMats,
    ...THEME_REFS.terraceMats,
    ...THEME_REFS.accentMats,
  ];
}

/**
 * Apply a theme palette onto registered interior shell materials without rebuilding geometry.
 */
export function applyInteriorPalette(refs, palette, opts = {}) {
  if (!refs || !palette) return;
  const {
    floorTint = palette.floorColor,
    terraceTint = null,
    accentTint = palette.accentGlow,
  } = opts;

  if (palette.wallColor != null && refs.wallMats) {
    for (const m of refs.wallMats) m?.color?.set?.(palette.wallColor);
  }
  if (floorTint != null && refs.floorMats) {
    for (const m of refs.floorMats) m?.color?.set?.(floorTint);
  }
  if (terraceTint != null && refs.terraceMats) {
    for (const m of refs.terraceMats) m?.color?.set?.(terraceTint);
  }
  if (accentTint != null && refs.accentMats) {
    for (const m of refs.accentMats) {
      if (m?.emissive?.set) m.emissive.set(accentTint);
      else m?.color?.set?.(accentTint);
    }
  }
}
