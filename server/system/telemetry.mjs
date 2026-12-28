import { execFile } from 'node:child_process';
import fsp from 'node:fs/promises';
import os from 'node:os';

const TCP_LISTEN_STATE = 2;
const DEFAULT_CACHE_MS = 2000;
const SCRIPT_TIMEOUT_MS = 30_000;
const MAX_BUFFER_BYTES = 16 * 1024 * 1024;

export const WINDOWS_CIM_SCRIPT = `$ErrorActionPreference='SilentlyContinue'
$e=[datetime]'1970-01-01'
$p=Get-CimInstance Win32_Process | ForEach-Object { [pscustomobject]@{ i=$_.ProcessId; pp=$_.ParentProcessId; n=$_.Name; x=$_.ExecutablePath; c=$_.CommandLine; w=$_.WorkingSetSize; t=[double]($_.KernelModeTime+$_.UserModeTime); s=$(if($_.CreationDate){[int64]($_.CreationDate.ToUniversalTime()-$e).TotalSeconds}else{0}); se=$_.SessionId } }
$f=Get-CimInstance Win32_PageFileUsage | Measure-Object -Property AllocatedBaseSize,CurrentUsage -Sum
$t=Get-NetTCPConnection | ForEach-Object { [pscustomobject]@{ l=$_.LocalPort; s=[int]$_.State; o=$_.OwningProcess } }
[pscustomobject]@{ p=@($p); fa=($f|Where-Object Property -eq 'AllocatedBaseSize').Sum; fu=($f|Where-Object Property -eq 'CurrentUsage').Sum; t=@($t) } | ConvertTo-Json -Compress -Depth 3`;

function defaultRunScript(script) {
  return new Promise((resolve) => {
    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command', script],
      { timeout: SCRIPT_TIMEOUT_MS, maxBuffer: MAX_BUFFER_BYTES, windowsHide: true },
      (err, stdout) => {
        if (err) {
          resolve('');
          return;
        }
        resolve(typeof stdout === 'string' ? stdout : '');
      }
    );
  });
}

function emptyReading() {
  return { procs: new Map(), pageTotal: 0, pageUsed: 0, tcp: [] };
}

function buildKidsMap(procs) {
  const kids = new Map();
  for (const proc of procs.values()) {
    if (!kids.has(proc.ppid)) kids.set(proc.ppid, []);
    kids.get(proc.ppid).push(proc.pid);
  }
  return kids;
}

function applyCpuDelta(cpuState, procs, atMs) {
  if (cpuState.prev && atMs > cpuState.at) {
    const dtSec = (atMs - cpuState.at) / 1000;
    for (const [pid, proc] of procs) {
      const prev = cpuState.prev.get(pid);
      if (prev && proc.start === prev.start && proc.cpuSec >= prev.cpuSec) {
        proc.cpu = Math.round(((proc.cpuSec - prev.cpuSec) / dtSec) * 1000) / 10;
      } else {
        proc.cpu = 0;
      }
    }
  } else {
    for (const proc of procs.values()) {
      proc.cpu = 0;
    }
  }
  cpuState.prev = procs;
  cpuState.at = atMs;
}

/**
 * Parse compact JSON returned by `WINDOWS_CIM_SCRIPT` into normalized process, pagefile, and TCP records.
 */
export function parseWindowsReading(json, now = Date.now()) {
  if (typeof json !== 'string' || !json.trim()) return null;
  let parsed;
  try {
    parsed = JSON.parse(json);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== 'object') return null;

  const procs = new Map();
  const procRows = Array.isArray(parsed.p) ? parsed.p : parsed.p ? [parsed.p] : [];
  for (const row of procRows) {
    if (!row || row.i == null) continue;
    const pid = Number(row.i);
    if (!Number.isFinite(pid)) continue;
    const start = Number(row.s) || 0;
    const mem = Number(row.w) || 0;
    procs.set(pid, {
      pid,
      ppid: Number(row.pp ?? 0),
      pgid: pid,
      uid: Number(row.se ?? 0),
      rss: mem,
      mem,
      start,
      up: start ? Math.max(0, Math.round(now / 1000 - start)) : 0,
      cpuSec: (Number(row.t) || 0) / 1e7,
      cpu: 0,
      comm: row.x || row.n || '',
      args: row.c || row.n || '',
    });
  }

  const tcpRows = Array.isArray(parsed.t) ? parsed.t : parsed.t ? [parsed.t] : [];
  const tcp = tcpRows.map((row) => ({
    port: Number(row.l),
    state: Number(row.s),
    pid: Number(row.o),
  }));

  return {
    procs,
    pageTotal: (Number(parsed.fa) || 0) * 1024 ** 2,
    pageUsed: (Number(parsed.fu) || 0) * 1024 ** 2,
    tcp,
  };
}

/**
 * Create a cached Windows telemetry reader backed by PowerShell CIM queries.
 */
export function createTelemetry({
  runScript = defaultRunScript,
  now = Date.now,
  cacheMs = DEFAULT_CACHE_MS,
} = {}) {
  const ttl = Number.isFinite(Number(cacheMs)) ? Math.max(0, Number(cacheMs)) : DEFAULT_CACHE_MS;
  const cpuState = { prev: null, at: 0 };
  let last = null;
  let lastAt = 0;
  let pending = null;

  async function read() {
    const current = Number(now());
    if (last && current - lastAt < ttl) {
      return last;
    }
    if (!pending) {
      pending = Promise.resolve()
        .then(() => runScript(WINDOWS_CIM_SCRIPT))
        .then((output) => {
          const ts = Number(now());
          const reading = parseWindowsReading(output, ts);
          if (reading) {
            applyCpuDelta(cpuState, reading.procs, ts);
            last = reading;
            lastAt = ts;
          }
          return last || emptyReading();
        })
        .catch(() => last || emptyReading())
        .finally(() => {
          pending = null;
        });
    }
    return pending;
  }

  async function processes() {
    const reading = await read();
    return { procs: reading.procs, kids: buildKidsMap(reading.procs) };
  }

  function memoryFromReading(reading) {
    const total = os.totalmem();
    const used = total - os.freemem();
    const left = total > 0 ? 1 - used / total : 1;
    return {
      total,
      used,
      compressed: 0,
      swapTotal: reading.pageTotal,
      swapUsed: reading.pageUsed,
      pressure: left < 0.08 ? 'critical' : left < 0.18 ? 'warn' : 'normal',
    };
  }

  async function memory() {
    return memoryFromReading(await read());
  }

  async function disk() {
    try {
      const stats = await fsp.statfs(`${process.env.SystemDrive || 'C:'}\\`);
      const total = stats.blocks * stats.bsize;
      const free = stats.bavail * stats.bsize;
      return { total, free, used: total - free };
    } catch {
      return { total: 0, free: 0, used: 0 };
    }
  }

  async function listeners() {
    const reading = await read();
    const map = new Map();
    for (const row of reading.tcp) {
      if (row.state === TCP_LISTEN_STATE && row.port > 0 && row.pid > 0) {
        if (!map.has(row.pid)) map.set(row.pid, new Set());
        map.get(row.pid).add(row.port);
      }
    }
    return map;
  }

  async function snapshot() {
    const reading = await read();
    const diskInfo = await disk();
    const memInfo = memoryFromReading(reading);
    const listenObj = {};
    for (const row of reading.tcp) {
      if (row.state === TCP_LISTEN_STATE && row.port > 0 && row.pid > 0) {
        if (!listenObj[row.pid]) listenObj[row.pid] = [];
        if (!listenObj[row.pid].includes(row.port)) listenObj[row.pid].push(row.port);
      }
    }
    return {
      ts: Number(now()),
      processes: Array.from(reading.procs.values()),
      memory: memInfo,
      disk: diskInfo,
      listeners: listenObj,
    };
  }

  return { snapshot, processes, memory, disk, listeners };
}
