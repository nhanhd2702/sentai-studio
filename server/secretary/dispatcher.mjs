import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { RANGERS } from '../squads/classifier.mjs';

const LOCAL_API_TIMEOUT_MS = 5000;
const CLI_TIMEOUT_MS = 10_000;
const CREATE_CONVERSATION_PATH = '/product.v1.ConversationService/CreateConversation';

function nonEmptyString(value) {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : '';
}

function resolveRangerLabel(ranger) {
  const key = nonEmptyString(ranger).toLowerCase();
  const info = RANGERS[key];
  if (info) {
    return `${info.name} (${info.role})`;
  }
  const raw = nonEmptyString(ranger);
  if (raw) {
    return raw;
  }
  return `${RANGERS.blue.name} (${RANGERS.blue.role})`;
}

function resolveSquadLabel(squad) {
  if (typeof squad === 'string') {
    return squad.trim();
  }
  if (squad && typeof squad === 'object' && !Array.isArray(squad)) {
    return nonEmptyString(squad.label) || nonEmptyString(squad.name) || nonEmptyString(squad.id);
  }
  return '';
}

/**
 * Format a clean Antigravity handoff prompt carrying workspace, Ranger role,
 * optional Squad label, and the user's prompt.
 *
 * @param {{ prompt?: string, workspace?: string, ranger?: string, squad?: string | { id?: string, label?: string, name?: string } }} [input]
 * @returns {string}
 */
export function buildHandoffPrompt({ prompt, workspace, ranger, squad } = {}) {
  const lines = [];
  const cleanWorkspace = nonEmptyString(workspace);
  const squadLabel = resolveSquadLabel(squad);
  const rangerLabel = resolveRangerLabel(ranger);
  const cleanPrompt = nonEmptyString(prompt);

  if (cleanWorkspace) {
    lines.push(`Workspace: ${cleanWorkspace}`);
  }
  if (squadLabel) {
    lines.push(`Squad: ${squadLabel}`);
  }
  lines.push(`Ranger: ${rangerLabel}`);

  if (cleanPrompt) {
    lines.push('', cleanPrompt);
  }

  return lines.join('\n');
}

/**
 * Load Antigravity Language Server bridge credentials from environment variables
 * first, falling back to `<dataDir>/bridge.json`. Returns `null` cleanly if missing,
 * unreadable, invalid JSON, or missing required fields.
 *
 * @param {string} dataDir
 * @param {Record<string, string | undefined>} [env]
 * @returns {{ address: string, csrfToken: string } | null}
 */
export function loadBridgeConfig(dataDir, env = process.env) {
  const envMap = env && typeof env === 'object' ? env : {};
  const envAddress = nonEmptyString(envMap.ANTIGRAVITY_LS_ADDRESS);
  const envToken = nonEmptyString(envMap.ANTIGRAVITY_CSRF_TOKEN);
  if (envAddress && envToken) {
    return { address: envAddress, csrfToken: envToken };
  }

  const cleanDir = nonEmptyString(dataDir);
  if (!cleanDir) {
    return null;
  }

  const bridgePath = path.join(cleanDir, 'bridge.json');
  try {
    const raw = fs.readFileSync(bridgePath, 'utf8');
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return null;
    }
    const address = nonEmptyString(parsed.address);
    const csrfToken = nonEmptyString(parsed.csrfToken);
    if (!address || !csrfToken) {
      return null;
    }
    return { address, csrfToken };
  } catch {
    return null;
  }
}

function buildConversationUrl(address) {
  const trimmed = address.replace(/\/+$/, '');
  const baseUrl = /^https?:\/\//i.test(trimmed) ? trimmed : `http://${trimmed}`;
  return `${baseUrl}${CREATE_CONVERSATION_PATH}`;
}

function extractConversationId(payload) {
  if (!payload || typeof payload !== 'object') return undefined;
  return (
    nonEmptyString(payload.conversationId) ||
    nonEmptyString(payload.conversation_id) ||
    nonEmptyString(payload.id) ||
    undefined
  );
}

/**
 * Build CLI arguments for `agy`, placing flags before `--print=<prompt>` so
 * `--print` never consumes subsequent flags as its prompt.
 *
 * @param {{ workspace?: string }} [task]
 * @param {string} [handoffPrompt]
 * @returns {string[]}
 */
export function buildCliArgs(task, handoffPrompt) {
  const workspace = nonEmptyString(task?.workspace);
  return [
    '--output-format',
    'json',
    ...(workspace ? ['--add-dir', workspace] : []),
    `--print=${String(handoffPrompt ?? '')}`,
  ];
}

/**
 * Default Tier 2 CLI runner invoking `agy` with a strict 10s timeout.
 *
 * @param {{ workspace?: string }} task
 * @param {string} handoffPrompt
 * @param {typeof execFile} [execFileFn]
 * @returns {Promise<{ ok: boolean, conversationId?: string, error?: string }>}
 */
export function defaultRunCli(task, handoffPrompt, execFileFn = execFile) {
  const args = buildCliArgs(task, handoffPrompt);

  return new Promise((resolve) => {
    execFileFn('agy', args, { timeout: CLI_TIMEOUT_MS, windowsHide: true }, (err, stdout, stderr) => {
      if (err) {
        const msg = nonEmptyString(stderr) || err.message || 'agy CLI failed';
        resolve({ ok: false, error: msg });
        return;
      }

      let conversationId;
      const out = nonEmptyString(stdout);
      if (out) {
        try {
          conversationId = extractConversationId(JSON.parse(out));
        } catch {
          conversationId = undefined;
        }
      }

      resolve({
        ok: true,
        ...(conversationId ? { conversationId } : {}),
      });
    });
  });
}

function toErrorMessage(err) {
  if (!err) return 'Unknown error';
  if (typeof err === 'string') return err;
  if (typeof err.message === 'string' && err.message) return err.message;
  return String(err);
}

/**
 * Create a 3-tier zero-cost Antigravity dispatcher:
 * 1. Local Antigravity Language Server HTTP API (`local_api`)
 * 2. Local `agy` CLI (`cli`)
 * 3. Always-safe queued handoff prompt (`handoff`)
 *
 * @param {{
 *   dataDir?: string,
 *   env?: Record<string, string | undefined>,
 *   fetchFn?: typeof fetch,
 *   runCli?: (task: Record<string, unknown>, handoffPrompt: string) => Promise<{ ok: boolean, conversationId?: string, error?: string }>
 * }} [options]
 */
export function createDispatcher({
  dataDir,
  env = process.env,
  fetchFn = fetch,
  runCli = defaultRunCli,
} = {}) {
  return {
    async dispatch(task) {
      const safeTask = task && typeof task === 'object' ? task : {};
      const handoffPrompt = buildHandoffPrompt(safeTask);
      const workspace = nonEmptyString(safeTask.workspace);
      let lastError = '';

      const bridgeConfig = loadBridgeConfig(dataDir, env);
      if (bridgeConfig && typeof fetchFn === 'function') {
        try {
          const url = buildConversationUrl(bridgeConfig.address);
          const res = await fetchFn(url, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'x-codeium-csrf-token': bridgeConfig.csrfToken,
            },
            signal: AbortSignal.timeout(LOCAL_API_TIMEOUT_MS),
            body: JSON.stringify({
              prompt: handoffPrompt,
              ...(workspace ? { workspace } : {}),
            }),
          });

          if (res && res.ok) {
            let data = {};
            if (typeof res.json === 'function') {
              try {
                data = await res.json();
              } catch {
                data = {};
              }
            }
            const conversationId = extractConversationId(data);
            return {
              ok: true,
              tier: 'local_api',
              status: 'active',
              ...(conversationId ? { conversationId } : {}),
              handoffPrompt,
            };
          }

          lastError = `Local API HTTP ${res ? res.status : 'unknown'}`;
        } catch (err) {
          lastError = toErrorMessage(err);
        }
      }

      if (typeof runCli === 'function') {
        try {
          const cliResult = await runCli(safeTask, handoffPrompt);
          if (cliResult && cliResult.ok) {
            const conversationId = extractConversationId(cliResult);
            return {
              ok: true,
              tier: 'cli',
              status: 'active',
              ...(conversationId ? { conversationId } : {}),
              handoffPrompt,
            };
          }
          if (cliResult && nonEmptyString(cliResult.error)) {
            lastError = nonEmptyString(cliResult.error);
          } else if (!lastError) {
            lastError = 'CLI dispatch unavailable';
          }
        } catch (err) {
          lastError = toErrorMessage(err);
        }
      }

      return {
        ok: true,
        tier: 'handoff',
        status: 'queued',
        handoffPrompt,
        ...(lastError ? { error: lastError } : {}),
      };
    },
  };
}
