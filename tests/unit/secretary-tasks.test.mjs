import { test, describe, mock } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  TASK_STATUSES,
  classifyTaskRole,
  createTaskStore,
} from '../../server/secretary/tasks.mjs';
import { loadSquadConfig } from '../../server/squads/classifier.mjs';

function makeTempDir(prefix = 'sentai-tasks-') {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

describe('Alpha secretary role classifier & Mini-Kanban task store', () => {
  test('TASK_STATUSES matches canonical Kanban columns', () => {
    assert.deepEqual(TASK_STATUSES, ['queued', 'active', 'attention', 'done']);
  });

  test('classifyTaskRole classifies Vietnamese and English prompts accurately', () => {
    // Red: planning, spec, architecture
    assert.equal(classifyTaskRole('Lập kế hoạch và thiết kế kiến trúc phase 2'), 'red');
    assert.equal(classifyTaskRole('Write spec and brainstorm architecture for API'), 'red');
    assert.equal(classifyTaskRole('Viết kế hoạch triển khai'), 'red');

    // Yellow: research, read, search, analyze
    assert.equal(classifyTaskRole('Tìm hiểu và đọc tài liệu phân tích log'), 'yellow');
    assert.equal(classifyTaskRole('Nghiên cứu cấu trúc thư mục server'), 'yellow');
    assert.equal(classifyTaskRole('Research and analyze search latency'), 'yellow');
    assert.equal(classifyTaskRole('Read the watcher module'), 'yellow');

    // Green: build, deploy, run command, ffmpeg, remotion, server, render
    assert.equal(classifyTaskRole('Chạy lệnh dựng video bằng ffmpeg và remotion'), 'green');
    assert.equal(classifyTaskRole('Build and deploy server bundle'), 'green');
    assert.equal(classifyTaskRole('Render 9:16 intro clip'), 'green');

    // Pink: test, review, fix bug, audit, qa
    assert.equal(classifyTaskRole('Kiểm tra và kiểm thử sửa lỗi API'), 'pink');
    assert.equal(classifyTaskRole('Rà soát bảo mật cho route mới'), 'pink');
    assert.equal(classifyTaskRole('Run QA review, audit, and fix bug in auth'), 'pink');
    assert.equal(classifyTaskRole('Viết unit test cho tasks store'), 'pink');

    // Blue: default code, write, edit, implement, script
    assert.equal(classifyTaskRole('Viết kịch bản và lập trình module mới'), 'blue');
    assert.equal(classifyTaskRole('Sửa file cấu hình giao diện'), 'blue');
    assert.equal(classifyTaskRole('Implement helper script and edit config'), 'blue');

    // Avoid substring false positives & handle empty/unknown safely
    assert.equal(classifyTaskRole('Already explained in notes'), 'blue');
    assert.equal(classifyTaskRole(''), 'blue');
    assert.equal(classifyTaskRole(null), 'blue');
  });

  test('createTaskStore degrades cleanly when tasks.json is missing, corrupt, or malformed', () => {
    const dir = makeTempDir();
    try {
      const storeMissing = createTaskStore({ dataDir: dir });
      assert.deepEqual(storeMissing.list(), []);

      fs.writeFileSync(path.join(dir, 'tasks.json'), '{not-valid-json', 'utf8');
      const storeCorrupt = createTaskStore({ dataDir: dir });
      assert.deepEqual(storeCorrupt.list(), []);

      fs.writeFileSync(path.join(dir, 'tasks.json'), '{"tasks":"invalid"}', 'utf8');
      const storeWrongShape = createTaskStore({ dataDir: dir });
      assert.deepEqual(storeWrongShape.list(), []);

      fs.writeFileSync(path.join(dir, 'tasks.json'), '"just-a-string"', 'utf8');
      const storePrimitive = createTaskStore({ dataDir: dir });
      assert.deepEqual(storePrimitive.list(), []);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  test('createTaskStore persists atomically, classifies squad & ranger, and enforces status transitions', () => {
    const dir = makeTempDir();
    const squadConfig = loadSquadConfig(dir);
    let tick = 1000;
    const now = () => ++tick;

    try {
      const store = createTaskStore({ dataDir: dir, squadConfig, now });

      const t1 = store.create({
        title: 'Plan Kanban API',
        prompt: 'Lập kế hoạch cho Mini-Kanban API',
        workspace: 'D:\\AI\\Repos_Tools\\sentai-studio',
      });
      assert.ok(t1.id.startsWith('t-'));
      assert.equal(t1.status, 'queued');
      assert.equal(t1.ranger, 'red');
      assert.equal(t1.squad.id, 'dev');
      assert.equal(t1.source, 'web');
      assert.equal(t1.dispatchTier, null);
      assert.equal(t1.handoffPrompt, '');
      assert.equal(t1.sid, null);

      const t2 = store.create({
        title: 'Render shorts',
        prompt: 'Render video with remotion',
        workspace: 'D:\\Projects\\remotion-shorts',
        ranger: 'green',
        source: 'telegram',
      });
      assert.equal(t2.squad.id, 'content');
      assert.equal(t2.ranger, 'green');
      assert.equal(t2.source, 'telegram');

      // list() returns newest first and shallow-cloned objects
      const listed = store.list();
      assert.equal(listed.length, 2);
      assert.equal(listed[0].id, t2.id);
      assert.equal(listed[1].id, t1.id);
      listed[0].title = 'mutated-outside';
      assert.equal(store.get(t2.id).title, 'Render shorts');
      assert.equal(store.get('non-existent'), null);

      // Valid status transitions
      assert.equal(store.move(t1.id, 'active').status, 'active');
      assert.equal(store.move(t1.id, 'attention').status, 'attention');
      assert.equal(store.move(t1.id, 'done').status, 'done');
      assert.equal(store.move('non-existent', 'active'), null);

      // Invalid status rejection
      assert.throws(() => store.move(t1.id, 'invalid-status'), /Invalid task status/i);
      assert.throws(() => store.update(t1.id, { status: 'archived' }), /Invalid task status/i);
      assert.equal(store.update('non-existent', { title: 'x' }), null);

      // Update workspace re-classifies squad
      const updated = store.update(t2.id, {
        title: 'Render shorts v2',
        workspace: 'D:\\Temp\\misc',
      });
      assert.equal(updated.title, 'Render shorts v2');
      assert.equal(updated.squad.id, 'support');

      // attachDispatch updates dispatch metadata
      const dispatched = store.attachDispatch(t2.id, {
        tier: 'cli',
        status: 'active',
        conversationId: 'conv-123',
        handoffPrompt: 'Run render now',
      });
      assert.equal(dispatched.dispatchTier, 'cli');
      assert.equal(dispatched.status, 'active');
      assert.equal(dispatched.sid, 'conv-123');
      assert.equal(dispatched.handoffPrompt, 'Run render now');
      assert.equal(dispatched.dispatchError, null);

      // Verify atomic JSON persistence on disk & reload
      assert.equal(fs.existsSync(path.join(dir, 'tasks.json.tmp')), false);
      const rawDisk = JSON.parse(fs.readFileSync(path.join(dir, 'tasks.json'), 'utf8'));
      assert.ok(Array.isArray(rawDisk.tasks));
      assert.equal(rawDisk.tasks.length, 2);

      const reloaded = createTaskStore({ dataDir: dir, squadConfig, now });
      assert.equal(reloaded.list().length, 2);
      assert.equal(reloaded.get(t2.id).sid, 'conv-123');

      // Remove and ensure reloaded ID generation never collides
      assert.equal(reloaded.remove(t1.id), true);
      assert.equal(reloaded.remove(t1.id), false);
      assert.equal(reloaded.list().length, 1);

      const fixedClockStore = createTaskStore({ dataDir: dir, squadConfig, now: () => 1002 });
      const t3 = fixedClockStore.create({ title: 'Follow-up task', prompt: 'Edit notes' });
      assert.notEqual(t3.id, t2.id);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  test('syncFromSession binds handoff tasks by workspace + prompt prefix and tracks session lifecycle', () => {
    const dir = makeTempDir();
    let tick = 5000;
    const now = () => ++tick;

    try {
      const store = createTaskStore({ dataDir: dir, now });

      // 1. Direct SID match: queued -> active -> attention -> active -> done
      const directTask = store.create({
        title: 'Build auth guard',
        prompt: 'Implement PIN auth middleware',
        workspace: 'D:\\AI\\Repos_Tools\\sentai-studio',
      });
      store.attachDispatch(directTask.id, {
        tier: 'cli',
        status: 'queued',
        conversationId: 'sid-direct-1',
      });

      assert.equal(
        store.syncFromSession({
          sid: 'sid-direct-1',
          cwd: 'D:\\AI\\Repos_Tools\\sentai-studio',
          status: 'running',
        }),
        true
      );
      assert.equal(store.get(directTask.id).status, 'active');

      // Error/stuck/danger moves task to attention
      assert.equal(
        store.syncFromSession({
          sid: 'sid-direct-1',
          cwd: 'D:\\AI\\Repos_Tools\\sentai-studio',
          status: 'running',
          stuck: true,
        }),
        true
      );
      assert.equal(store.get(directTask.id).status, 'attention');

      // Recovery back to running moves attention -> active
      assert.equal(
        store.syncFromSession({
          sid: 'sid-direct-1',
          cwd: 'D:\\AI\\Repos_Tools\\sentai-studio',
          status: 'running',
        }),
        true
      );
      assert.equal(store.get(directTask.id).status, 'active');

      // Idle transitions active -> done
      assert.equal(
        store.syncFromSession({
          sid: 'sid-direct-1',
          cwd: 'D:\\AI\\Repos_Tools\\sentai-studio',
          status: 'idle',
        }),
        true
      );
      assert.equal(store.get(directTask.id).status, 'done');

      // Repeat idle on done does not change anything
      assert.equal(
        store.syncFromSession({
          sid: 'sid-direct-1',
          cwd: 'D:\\AI\\Repos_Tools\\sentai-studio',
          status: 'idle',
        }),
        false
      );

      // 2. Handoff queued task without sid matches by workspace + prompt prefix
      const handoffTask = store.create({
        title: 'Audit quota parser',
        prompt: 'Kiểm tra và sửa lỗi parser quota trong accounts',
        workspace: 'D:\\AI\\Repos_Tools\\sentai-studio',
      });
      store.attachDispatch(handoffTask.id, {
        tier: 'handoff',
        status: 'queued',
        handoffPrompt: 'Kiểm tra và sửa lỗi parser quota trong accounts',
      });

      // Different workspace should not match
      assert.equal(
        store.syncFromSession({
          sid: 'sid-handoff-99',
          cwd: 'D:\\Projects\\other-repo',
          title: 'Kiểm tra và sửa lỗi parser quota',
          status: 'running',
        }),
        false
      );

      // Historical idle session in the same workspace must NOT hijack queued handoff task
      assert.equal(
        store.syncFromSession({
          sid: 'sid-historical-idle',
          cwd: 'D:\\AI\\Repos_Tools\\sentai-studio',
          title: 'Kiểm tra và sửa lỗi parser quota trong accounts',
          status: 'idle',
        }),
        false
      );
      assert.equal(store.get(handoffTask.id).status, 'queued');
      assert.equal(store.get(handoffTask.id).sid, null);

      // Non-handoff queued task & short-prompt substring must NOT hijack unrelated session
      const shortQueuedTask = store.create({
        title: 'fix',
        prompt: 'fix',
        workspace: 'D:\\AI\\Repos_Tools\\sentai-studio',
      });
      store.attachDispatch(shortQueuedTask.id, {
        tier: 'handoff',
        status: 'queued',
        handoffPrompt: 'fix',
      });
      assert.equal(
        store.syncFromSession({
          sid: 'sid-unrelated-short',
          cwd: 'D:\\AI\\Repos_Tools\\sentai-studio',
          title: 'prefix config setup',
          status: 'running',
        }),
        false
      );
      assert.equal(store.get(shortQueuedTask.id).sid, null);

      // Matching normalized workspace + prompt prefix binds sid and transitions to active
      assert.equal(
        store.syncFromSession({
          sid: 'sid-handoff-99',
          cwd: 'd:/ai/repos_tools/sentai-studio/',
          title: 'Kiểm tra và sửa lỗi parser quota trong accounts',
          status: 'running',
        }),
        true
      );
      const syncedHandoff = store.get(handoffTask.id);
      assert.equal(syncedHandoff.sid, 'sid-handoff-99');
      assert.equal(syncedHandoff.status, 'active');

      // Danger flag on bound session moves task to attention
      assert.equal(
        store.syncFromSession({
          sid: 'sid-handoff-99',
          cwd: 'D:\\AI\\Repos_Tools\\sentai-studio',
          status: 'running',
          danger: true,
        }),
        true
      );
      assert.equal(store.get(handoffTask.id).status, 'attention');

      // Recover and verify lastError also triggers attention
      assert.equal(
        store.syncFromSession({
          sid: 'sid-handoff-99',
          cwd: 'D:\\AI\\Repos_Tools\\sentai-studio',
          status: 'running',
        }),
        true
      );
      assert.equal(
        store.syncFromSession({
          sid: 'sid-handoff-99',
          cwd: 'D:\\AI\\Repos_Tools\\sentai-studio',
          status: 'running',
          lastError: 'Tool execution failed',
        }),
        true
      );
      assert.equal(store.get(handoffTask.id).status, 'attention');
      assert.equal(store.get(handoffTask.id).dispatchError, 'Tool execution failed');

      // Recovery back to running clears stale dispatchError
      assert.equal(
        store.syncFromSession({
          sid: 'sid-handoff-99',
          cwd: 'D:\\AI\\Repos_Tools\\sentai-studio',
          status: 'running',
        }),
        true
      );
      assert.equal(store.get(handoffTask.id).status, 'active');
      assert.equal(store.get(handoffTask.id).dispatchError, null);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  test('writeAtomicJson falls back to copyFileSync + unlinkSync on Windows EPERM rename', () => {
    const dir = makeTempDir();
    let renameCalls = 0;
    const renameMock = mock.method(fs, 'renameSync', () => {
      renameCalls += 1;
      const err = new Error('EPERM: operation not permitted, rename');
      err.code = 'EPERM';
      throw err;
    });

    try {
      const store = createTaskStore({ dataDir: dir, now: () => 9001 });
      const created = store.create({
        title: 'Windows lock fallback',
        prompt: 'Write tasks safely on EPERM',
      });

      assert.equal(renameCalls, 1);
      assert.equal(fs.existsSync(path.join(dir, 'tasks.json.tmp')), false);
      const disk = JSON.parse(fs.readFileSync(path.join(dir, 'tasks.json'), 'utf8'));
      assert.equal(disk.tasks.length, 1);
      assert.equal(disk.tasks[0].id, created.id);
    } finally {
      renameMock.mock.restore();
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
