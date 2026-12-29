// Default Sentai HQ Office world theme implementing ThemeContract.
// Delegates 3D city construction to ctx.buildCity so this module remains Node-importable.
import { applyInteriorPalette } from '../../world/theme-refs.js';

export const OFFICE_THEME = {
  id: 'office',
  label: { vi: 'Văn phòng Sentai HQ', en: 'Sentai HQ Office' },
  palette: {
    skyDay: '#BFD8F2',
    skyNight: '#0F1626',
    fogColor: '#C9DDF2',
    floorColor: '#FFFFFF',
    wallColor: '#EEE8DE',
    accentGlow: '#00ACC1',
  },
  lighting: {
    sunColor: '#FFF3DF',
    ambientIntensity: 0.72,
    nightLamps: true,
  },
  buildBackdrop(group, reachBox, ctx) {
    if (typeof ctx?.buildCity === 'function') {
      return ctx.buildCity(group, reachBox, ctx);
    }
    return { update() {}, night() {} };
  },
  applyInteriorTheme(refs) {
    applyInteriorPalette(refs, OFFICE_THEME.palette, {
      floorTint: '#FFFFFF',
      terraceTint: '#3A3F47',
    });
  },
  updateAmbient() {},
  ambientSound: 'office',
};

export default OFFICE_THEME;
