import path from 'node:path';

/**
 * Derive a display project name from a workspace directory path.
 */
export function projectName(cwd) {
  return (cwd && typeof cwd === 'string' ? path.basename(cwd.replace(/[\\/]+$/, '')) : '') || 'Workspace';
}

/**
 * Compute concurrent Megazord swarm state across active sessions sharing a project.
 */
export function computeMegazord(sessions, threshold = 3) {
  const iterable = sessions instanceof Map ? sessions.values() : sessions;
  if (!iterable || typeof iterable[Symbol.iterator] !== 'function') {
    return { active: false, projects: [] };
  }
  const minThreshold = Math.max(1, Number.isFinite(threshold) ? threshold : 3);
  const grouped = new Map();

  for (const session of iterable) {
    if (!session || session.evicted) continue;
    if (session.status !== 'running' && session.status !== 'work') continue;
    const project = session.project || projectName(session.cwd);
    let entry = grouped.get(project);
    if (!entry) {
      entry = { project, count: 0, rangers: new Set() };
      grouped.set(project, entry);
    }
    entry.count += 1;
    if (session.ranger) entry.rangers.add(session.ranger);
  }

  const projects = Array.from(grouped.values())
    .filter((entry) => entry.count >= minThreshold)
    .map((entry) => ({
      project: entry.project,
      count: entry.count,
      rangers: Array.from(entry.rangers),
    }))
    .sort((a, b) => b.count - a.count || a.project.localeCompare(b.project));

  return { active: projects.length > 0, projects };
}
