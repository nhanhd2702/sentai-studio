import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_SQUADS_PATH = path.resolve(__dirname, '../../data/squads.default.json');

/**
 * Canonical 5-Ranger + Alpha color & 3D zone definitions.
 */
export const RANGERS = Object.freeze({
  alpha: Object.freeze({ id: 'alpha', name: 'Alpha', role: 'Secretary', color: '#00ACC1', zone: 'SecretaryHub' }),
  red: Object.freeze({ id: 'red', name: 'Red', role: 'Planner', color: '#E53935', zone: 'WorkDesks' }),
  blue: Object.freeze({ id: 'blue', name: 'Blue', role: 'Builder', color: '#1E88E5', zone: 'WorkDesks' }),
  yellow: Object.freeze({ id: 'yellow', name: 'Yellow', role: 'Researcher', color: '#FDD835', zone: 'ResearchZone' }),
  green: Object.freeze({ id: 'green', name: 'Green', role: 'Operator', color: '#43A047', zone: 'ServerZone' }),
  pink: Object.freeze({ id: 'pink', name: 'Pink', role: 'Reviewer', color: '#EC407A', zone: 'WorkDesks' }),
});

const BUILTIN_SQUADS = [
  {
    id: 'dev',
    label: 'DEV',
    color: '#1E88E5',
    priorityKeywords: ['sentai-studio', 'antigravity'],
    keywords: ['sentai', 'ai project', 'app', 'api', 'server', 'web'],
    markers: ['package.json', '.git'],
  },
  {
    id: 'content',
    label: 'CONTENT',
    color: '#FB8C00',
    keywords: ['content', 'video', 'remotion', 'capcut', 'thansohoc', 'moneyprinter', 'studio'],
    exclude: ['sentai-studio'],
  },
  {
    id: 'support',
    label: 'SUPPORT',
    color: '#8E24AA',
    default: true,
  },
];

const PLAN_TOOLS = new Set([
  'exit_plan_mode',
  'enter_plan_mode',
  'update_steps',
  'brainstorming',
  'ask_question',
]);

const EDIT_TOOLS = new Set([
  'edit_file',
  'write_file',
  'write_to_file',
  'replace_file_content',
  'multi_replace_file_content',
]);

const READ_TOOLS = new Set([
  'read_file',
  'view_file',
  'search_web',
  'grep_search',
  'find_by_name',
  'list_dir',
]);

const TEST_COMMAND_RE = /\b(npm|pnpm|yarn)\s+test\b|\bnode\s+--test\b|\bpytest\b|\bvitest\b|\bplaywright\s+test\b|\bjest\b/i;

function isValidRuleList(value) {
  return (
    Array.isArray(value) &&
    value.length > 0 &&
    value.every(
      (rule) =>
        rule &&
        typeof rule === 'object' &&
        typeof rule.id === 'string' &&
        rule.id.length > 0 &&
        typeof rule.label === 'string' &&
        typeof rule.color === 'string'
    )
  );
}

function tryReadRules(filePath) {
  if (!filePath || typeof filePath !== 'string') return null;
  try {
    const raw = fs.readFileSync(filePath, 'utf8');
    const parsed = JSON.parse(raw);
    return isValidRuleList(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

/**
 * Load squad classification rules from `<dataDir>/squads.json`,
 * falling back to `defaultPath` and then built-in rules.
 *
 * @param {string} dataDir
 * @param {string} [defaultPath]
 * @returns {Array<Record<string, unknown>>}
 */
export function loadSquadConfig(dataDir, defaultPath = DEFAULT_SQUADS_PATH) {
  const customPath = dataDir ? path.join(dataDir, 'squads.json') : null;
  return (
    tryReadRules(customPath) ||
    tryReadRules(defaultPath) ||
    BUILTIN_SQUADS.map((rule) => ({ ...rule }))
  );
}

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function matchesKeyword(haystack, keywords) {
  if (!haystack || !Array.isArray(keywords)) return false;
  return keywords.some((kw) => {
    if (typeof kw !== 'string' || kw.length === 0) return false;
    const normalized = kw.toLowerCase();
    if (normalized.length <= 4) {
      return new RegExp(`(?<![a-z0-9])${escapeRegex(normalized)}(?![a-z0-9])`).test(haystack);
    }
    return haystack.includes(normalized);
  });
}

function isExcluded(haystack, rule) {
  return matchesKeyword(haystack, rule?.exclude);
}

function toSquadResult(rule) {
  return {
    id: rule.id,
    label: rule.label,
    color: rule.color,
  };
}

function hasAnyMarker(cwd, markers) {
  if (!cwd || typeof cwd !== 'string' || !Array.isArray(markers) || markers.length === 0) {
    return false;
  }
  try {
    if (!fs.existsSync(cwd)) return false;
    return markers.some((marker) => typeof marker === 'string' && marker.length > 0 && fs.existsSync(path.join(cwd, marker)));
  } catch {
    return false;
  }
}

/**
 * Classify a working directory into `dev`, `content`, or `support`.
 * Priority:
 *  1. Explicit `priorityKeywords` (e.g. `sentai-studio`, `antigravity`)
 *  2. Non-dev rules (`content`, etc.) before generic dev keywords or disk markers
 *  3. Remaining `dev` keywords (`ai project`, `app`, `api`, `server`, `web`)
 *  4. Disk markers (`package.json`, `.git`) when `cwd` exists on disk
 *  5. Default fallback (`support`)
 *
 * @param {string} cwd
 * @param {Array<Record<string, unknown>>} [rules]
 * @returns {{ id: string, label: string, color: string }}
 */
export function classifySquad(cwd, rules) {
  const activeRules = isValidRuleList(rules) ? rules : BUILTIN_SQUADS;
  const haystack = typeof cwd === 'string' ? cwd.toLowerCase() : '';

  for (const rule of activeRules) {
    if (!isExcluded(haystack, rule) && matchesKeyword(haystack, rule.priorityKeywords)) {
      return toSquadResult(rule);
    }
  }

  for (const rule of activeRules) {
    if (rule.id === 'dev' || rule.default) continue;
    if (!isExcluded(haystack, rule) && matchesKeyword(haystack, rule.keywords)) {
      return toSquadResult(rule);
    }
  }

  for (const rule of activeRules) {
    if (rule.default) continue;
    if (!isExcluded(haystack, rule) && matchesKeyword(haystack, rule.keywords)) {
      return toSquadResult(rule);
    }
  }

  for (const rule of activeRules) {
    if (rule.default) continue;
    if (!isExcluded(haystack, rule) && hasAnyMarker(cwd, rule.markers)) {
      return toSquadResult(rule);
    }
  }

  const fallback =
    activeRules.find((rule) => rule.default) ||
    activeRules.find((rule) => rule.id === 'support') ||
    BUILTIN_SQUADS[BUILTIN_SQUADS.length - 1];
  return toSquadResult(fallback);
}

function extractFile(toolInput) {
  if (!toolInput || typeof toolInput !== 'object') return undefined;
  const candidate = toolInput.Path ?? toolInput.TargetFile ?? toolInput.AbsolutePath ?? toolInput.path;
  return typeof candidate === 'string' && candidate.length > 0 ? candidate : undefined;
}

/**
 * Map a tool invocation to one of the 5 Rangers, activity type, and 3D zone.
 *
 * @param {string} toolName
 * @param {Record<string, unknown>} [toolInput]
 * @returns {{ ranger: 'red' | 'blue' | 'yellow' | 'green' | 'pink', type: 'plan' | 'edit' | 'read' | 'cmd' | 'review', zone: string, label: string, file?: string }}
 */
export function classifyTool(toolName, toolInput = {}) {
  const name = typeof toolName === 'string' ? toolName : '';
  const input = toolInput && typeof toolInput === 'object' ? toolInput : {};
  const file = extractFile(input);

  if (PLAN_TOOLS.has(name)) {
    return {
      ranger: 'red',
      type: 'plan',
      zone: RANGERS.red.zone,
      label: name,
    };
  }

  if (EDIT_TOOLS.has(name)) {
    return {
      ranger: 'blue',
      type: 'edit',
      zone: RANGERS.blue.zone,
      label: file ? `${name}: ${path.basename(file)}` : name,
      ...(file ? { file } : {}),
    };
  }

  if (READ_TOOLS.has(name)) {
    return {
      ranger: 'yellow',
      type: 'read',
      zone: RANGERS.yellow.zone,
      label: file ? `${name}: ${path.basename(file)}` : name,
      ...(file ? { file } : {}),
    };
  }

  if (name === 'run_command') {
    const command = String(input.CommandLine ?? input.command ?? input.cmd ?? '');
    if (TEST_COMMAND_RE.test(command)) {
      return {
        ranger: 'pink',
        type: 'review',
        zone: RANGERS.pink.zone,
        label: 'Test / Review',
      };
    }
    return {
      ranger: 'green',
      type: 'cmd',
      zone: RANGERS.green.zone,
      label: 'Run Command',
    };
  }

  return {
    ranger: 'blue',
    type: 'edit',
    zone: RANGERS.blue.zone,
    label: name || 'Activity',
    ...(file ? { file } : {}),
  };
}

/**
 * Assign a 5-Ranger color based on subagent type and role.
 *
 * @param {string} [typeName]
 * @param {string} [role]
 * @returns {'red' | 'blue' | 'yellow' | 'green' | 'pink'}
 */
export function classifySubagent(typeName = '', role = '') {
  const combined = `${role ?? ''} ${typeName ?? ''}`;
  if (/\b(review(er)?|qa|test(er|ing)?|audit(or)?)\b/i.test(combined)) return 'pink';
  if (/\b(research(er)?|explor(e|er)|search)\b/i.test(combined)) return 'yellow';
  if (/\b(architect|plan(ner)?|design(er)?)\b/i.test(combined)) return 'red';
  if (/\b(devops|build(er)?|render(er)?)\b/i.test(combined)) return 'green';
  return 'blue';
}
