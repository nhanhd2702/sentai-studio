const COMMAND_TOOLS = new Set([
  'run_command',
  'bash',
  'shell',
  'exec',
  'powershell',
  'terminal',
  'send_command_input',
]);

/**
 * 12 high-risk command patterns checked before executing or surfacing shell actions.
 */
export const DANGER_PATTERNS = [
  {
    key: 'rm_rf',
    label: 'Recursive force delete (rm -rf)',
    pattern: /\brm\s+(?:-[a-zA-Z]*r[a-zA-Z]*f[a-zA-Z]*|-[a-zA-Z]*f[a-zA-Z]*r[a-zA-Z]*|--recursive\s+--force|--force\s+--recursive|-r\s+-f|-f\s+-r)\b/i,
  },
  {
    key: 'remove_item_force',
    label: 'Recursive force delete (PowerShell/CMD)',
    pattern: /(?:\b(?:Remove-Item|ri|del|rd|rmdir)\b[^\n;&|]*(?:-(?:Recurse|r)\b[^\n;&|]*-(?:Force|fo)\b|-(?:Force|fo)\b[^\n;&|]*-(?:Recurse|r)\b))|(?:\b(?:rd|rmdir)\b(?=[^\n;&|]*(?:\s|\/q)\/s(?=\s|\/|["'&|;<>\)]|$))(?=[^\n;&|]*(?:\s|\/s)\/q(?=\s|\/|["'&|;<>\)]|$)))|(?:\bdel\b(?=[^\n;&|]*(?:\s|\/[fq])\/s(?=\s|\/|["'&|;<>\)]|$))(?=[^\n;&|]*(?:\s|\/[sq])\/f(?=\s|\/|["'&|;<>\)]|$)))/i,
  },
  {
    key: 'git_reset_hard',
    label: 'Hard git reset',
    pattern: /\bgit\s+reset\s+--hard\b/i,
  },
  {
    key: 'git_push_force',
    label: 'Force git push',
    pattern: /\bgit\s+push\b[^\n;&|]*(?:--force(?:-with-lease)?\b|\s-f\b)/i,
  },
  {
    key: 'git_clean_fd',
    label: 'Force git clean',
    pattern: /\bgit\s+clean\b[^\n;&|]*(?:-[a-zA-Z]*f[a-zA-Z]*d[a-zA-Z]*|-[a-zA-Z]*d[a-zA-Z]*f[a-zA-Z]*|-f\s+-d|-d\s+-f)/i,
  },
  {
    key: 'sql_drop',
    label: 'SQL DROP DATABASE/SCHEMA/TABLE',
    pattern: /\bDROP\s+(?:DATABASE|SCHEMA|TABLE)\b/i,
  },
  {
    key: 'disk_format',
    label: 'Disk format or partition tool',
    pattern: /\b(?:Format-Volume|diskpart|format\s+[a-zA-Z]:)/i,
  },
  {
    key: 'docker_prune',
    label: 'Docker prune',
    pattern: /\bdocker\s+(?:system|volume|image|container|builder)\s+prune\b/i,
  },
  {
    key: 'remote_pipe_exec',
    label: 'Remote script piped to shell',
    pattern: /\b(?:curl|wget)\b[^\n|]*\|\s*(?:sudo\s+)?(?:ba|z|da)?sh\b|\b(?:iwr|Invoke-WebRequest|irm|Invoke-RestMethod)\b[^\n|]*\|\s*(?:iex|Invoke-Expression)\b/i,
  },
  {
    key: 'sudo',
    label: 'Elevated privileges (sudo)',
    pattern: /\bsudo\b/i,
  },
  {
    key: 'prod_deploy',
    label: 'Production deploy or destructive infrastructure command',
    pattern: /\b(?:deploy\b[^\n;&|]*--prod(?:uction)?|kubectl\s+delete\b|terraform\s+destroy\b|vercel\s+--prod\b)/i,
  },
  {
    key: 'chmod_777_recursive',
    label: 'Recursive world-writable permissions (chmod 777 -R)',
    pattern: /\bchmod\b[^\n;&|]*(?:-R\s+0?777|0?777\s+-R)\b/,
  },
];

function collectCandidates(payload) {
  if (typeof payload === 'string') return [payload];
  if (!payload || typeof payload !== 'object') return [];

  const rawToolName = payload.tool_name ?? payload.toolName;
  if (typeof rawToolName === 'string' && rawToolName.trim()) {
    if (!COMMAND_TOOLS.has(rawToolName.trim().toLowerCase())) {
      return [];
    }
  }

  const toolInput = payload.tool_input ?? payload.toolInput;
  const candidates = [];
  if (typeof toolInput === 'string') {
    candidates.push(toolInput);
  } else if (toolInput && typeof toolInput === 'object') {
    for (const key of ['CommandLine', 'command', 'cmd']) {
      if (typeof toolInput[key] === 'string') candidates.push(toolInput[key]);
    }
  }
  for (const key of ['CommandLine', 'command', 'detail']) {
    if (typeof payload[key] === 'string') candidates.push(payload[key]);
  }
  return candidates;
}

/**
 * Inspect an Antigravity tool payload and return the matched danger pattern key, or null.
 */
export function dangerKey(payload) {
  const candidates = collectCandidates(payload);
  for (const text of candidates) {
    const trimmed = text.trim();
    if (!trimmed) continue;
    for (const entry of DANGER_PATTERNS) {
      if (entry.pattern.test(trimmed)) {
        return entry.key;
      }
    }
  }
  return null;
}
