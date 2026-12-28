// Default Sentai HQ Office world theme implementing ThemeContract.
import { buildCity } from '../../world/backdrops/city.js';

export const OFFICE_THEME = {
  id: 'office',
  label: { vi: 'Văn phòng Sentai HQ', en: 'Sentai HQ Office' },
  palette: {
    skyDay: '#BFD8F2',
    skyNight: '#0F1626',
    fogColor: '#C9DDF2',
    floorColor: '#E8E3D9',
    wallColor: '#F4F0E8',
    accentGlow: '#00ACC1',
  },
  lighting: {
    sunColor: '#FFF3DF',
    ambientIntensity: 0.72,
    nightLamps: true,
  },
  buildBackdrop(group, reachBox, ctx) {
    return buildCity(group, reachBox, ctx);
  },
  applyInteriorTheme(refs, ctx) {},
  updateAmbient(dt, t, ctx) {},
  ambientSound: 'office',
};

export default OFFICE_THEME;
