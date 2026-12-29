// Registry of all four 3D world theme packs.
import { createThemeRegistry } from './contract.js';
import { OFFICE_THEME } from './office/index.js';
import { GARDEN_THEME } from './garden/index.js';
import { MOUNTAIN_THEME } from './mountain/index.js';
import { CITY_THEME } from './city/index.js';

export { OFFICE_THEME, GARDEN_THEME, MOUNTAIN_THEME, CITY_THEME };

export const ALL_THEMES = Object.freeze([
  OFFICE_THEME,
  GARDEN_THEME,
  MOUNTAIN_THEME,
  CITY_THEME,
]);

export const THEME_REGISTRY = createThemeRegistry(ALL_THEMES);

export default THEME_REGISTRY;
