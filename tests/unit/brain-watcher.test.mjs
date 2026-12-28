import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createBrainWatcher, extractCleanPrompt, extractWorkspaceDir } from '../../server/brain/watcher.mjs';

function makeTranscript(brainDir, sid, content) {
  const dir = path.join(brainDir, sid, '.system_generated', 'logs');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, 'transcript.jsonl');
  fs.writeFileSync(file, content, 'utf8');
  return file;
}

describe('brain watcher', () => {
  test('extractCleanPrompt strips metadata and extracts USER_REQUEST', () => {
    const raw = 'Active Workspaces:\n- D:\\AI\\Repos_Tools\\sentai-studio\n<USER_REQUEST>\nBuild task 1\n</USER_REQUEST>\n<ADDITIONAL_METADATA>x</ADDITIONAL_METADATA>';
    assert.equal(extractCleanPrompt(raw), 'Build task 1');
    assert.equal(extractWorkspaceDir(raw), path.normalize('D:\\AI\\Repos_Tools\\sentai-studio'));

    const noTag =
      '<SYSTEM_MESSAGE>sys</SYSTEM_MESSAGE>\n' +
      '<USER_SETTINGS_CHANGE>cfg</USER_SETTINGS_CHANGE>\n' +
      '<EPHEMERAL_MESSAGE>tmp</EPHEMERAL_MESSAGE>\n' +
      '  Plain request  \n' +
      '<ADDITIONAL_METADATA>meta</ADDITIONAL_METADATA>';
    assert.equal(extractCleanPrompt(noTag), 'Plain request');

    assert.equal(
      extractWorkspaceDir('Command Working Directory: D:\\proj\\demo'),
      path.normalize('D:\\proj\\demo')
    );
    assert.equal(
      extractWorkspaceDir('no workspace here', { Path: 'D:\\proj\\sub\\file.mjs' }),
      path.normalize('D:\\proj\\sub')
    );
    assert.equal(extractWorkspaceDir('no workspace here', { Path: 'relative/file.mjs' }), null);
    assert.equal(extractWorkspaceDir('no workspace here'), null);
  });

  test('streams prompt -> tool_start -> tool_end -> stop and extracts token usage', async () => {
    const brainDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sentai-brain-'));
    const events = [];
    const watcher = createBrainWatcher({
      brainDir,
      onEvent: async (e) => events.push(e),
      onSession: () => {}
    });
    try {
      const file = makeTranscript(brainDir, '11111111-1111-1111-1111-111111111111',
        JSON.stringify({ step_index: 0, type: 'USER_INPUT', content: '<USER_REQUEST>Run check</USER_REQUEST>' }) + '\n' +
        JSON.stringify({ step_index: 1, type: 'PLANNER_RESPONSE', model: 'gemini-2.5-pro', input_tokens: 1000, cache_read_tokens: 200, output_tokens: 50, tool_calls: [{ name: 'read_file', args: { Path: 'D:\\proj\\a.js' } }] }) + '\n'
      );
      await watcher.scan();
      assert.equal(events.length, 2);
      assert.equal(events[0].event, 'prompt');
      assert.equal(events[1].event, 'tool_start');
      assert.equal(events[1].usage.in, 1000);
      assert.equal(events[1].usage.cacheRead, 200);
      assert.equal(events[1].usage.out, 50);
      assert.equal(events[1].usage.model, 'gemini-2.5-pro');
      assert.equal(events[1].cwd, path.normalize('D:\\proj'));

      fs.appendFileSync(file,
        JSON.stringify({ step_index: 2, type: 'GENERIC', status: 'DONE', content: 'ok' }) + '\n' +
        JSON.stringify({ step_index: 3, type: 'PLANNER_RESPONSE', status: 'DONE', tool_calls: [] }) + '\n'
      );
      await watcher.scan();
      assert.equal(events[2].event, 'tool_end');
      assert.equal(events[2].toolName, 'read_file');
      assert.equal(events[2].toolResponse, 'ok');
      assert.equal(events[3].event, 'stop');

      fs.appendFileSync(file,
        JSON.stringify({ step_index: 4, type: 'PLANNER_RESPONSE', tool_calls: [{ name: 'run_command', args: { CommandLine: 'fail' } }] }) + '\n' +
        JSON.stringify({ step_index: 5, source: 'TOOL', status: 'ERROR', content: 'exit 1' }) + '\n'
      );
      await watcher.scan();
      assert.equal(events[4].event, 'tool_start');
      assert.equal(events[5].event, 'tool_error');
      assert.equal(events[5].toolName, 'run_command');
      assert.equal(events[5].error, 'exit 1');
    } finally {
      watcher.stop();
      fs.rmSync(brainDir, { recursive: true, force: true });
    }
  });

  test('Review Focus #1: frames to newline, skips malformed JSON, and resets on truncation', async () => {
    const brainDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sentai-brain-edge-'));
    const events = [];
    const errors = [];
    const watcher = createBrainWatcher({
      brainDir,
      onEvent: async (e) => events.push(e),
      onSession: () => {},
      onError: (err) => errors.push(err)
    });
    try {
      const file = makeTranscript(brainDir, '22222222-2222-2222-2222-222222222222',
        '{corrupted-json\n{"step_index":0,"type":"USER_INPUT","content":"<USER_REQUEST>One</USER_REQUEST>"}\n{"step_index":1,"type":"USER_INP'
      );
      await watcher.scan();
      assert.equal(events.length, 1);
      assert.equal(events[0].prompt, 'One');
      assert.equal(errors.length, 1);

      // Complete the trailing partial line
      fs.appendFileSync(file, 'UT","content":"<USER_REQUEST>Two</USER_REQUEST>"}\n');
      await watcher.scan();
      assert.equal(events.length, 2);
      assert.equal(events[1].prompt, 'Two');

      // Truncate file and write a fresh step 0
      fs.writeFileSync(file, '{"step_index":0,"type":"USER_INPUT","content":"<USER_REQUEST>Reset</USER_REQUEST>"}\n');
      await watcher.scan();
      assert.equal(events.length, 3);
      assert.equal(events[2].prompt, 'Reset');
    } finally {
      watcher.stop();
      fs.rmSync(brainDir, { recursive: true, force: true });
    }
  });

  test('caps displayed active sessions at maxSessions=9 sorted newest first', async () => {
    const brainDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sentai-brain-cap-'));
    const sessionUpdates = [];
    const watcher = createBrainWatcher({
      brainDir,
      maxSessions: 9,
      onEvent: async () => {},
      onSession: (rec) => sessionUpdates.push(rec)
    });
    try {
      const base = Date.now() - 20_000;
      for (let i = 0; i < 12; i++) {
        const sid = `00000000-0000-0000-0000-${String(i).padStart(12, '0')}`;
        const f = makeTranscript(brainDir, sid, `{"step_index":0,"type":"USER_INPUT","content":"<USER_REQUEST>Task ${i}</USER_REQUEST>"}\n`);
        const t = new Date(base + i * 1000);
        fs.utimesSync(f, t, t);
      }
      const processed = await watcher.scan();
      assert.equal(processed, 9);
      const sessions = watcher.getSessions();
      assert.equal(sessions.size, 9);
      const ids = Array.from(sessions.keys());
      assert.equal(ids[0], '00000000-0000-0000-0000-000000000011');
      assert.equal(ids[8], '00000000-0000-0000-0000-000000000003');

      // Add a newer session to force eviction of session 000000000003
      const newestSid = '00000000-0000-0000-0000-000000000099';
      const nf = makeTranscript(brainDir, newestSid, '{"step_index":0,"type":"USER_INPUT","content":"<USER_REQUEST>Newest</USER_REQUEST>"}\n');
      const nt = new Date(base + 30_000);
      fs.utimesSync(nf, nt, nt);
      await watcher.scan();
      assert.equal(watcher.getSessions().size, 9);
      assert.equal(watcher.getSessions().has('00000000-0000-0000-0000-000000000003'), false);
      assert.ok(sessionUpdates.some((rec) => rec.sid === '00000000-0000-0000-0000-000000000003' && rec.evicted === true));
    } finally {
      watcher.stop();
      fs.rmSync(brainDir, { recursive: true, force: true });
    }
  });

  test('fast-forwards huge history only when skipInitialHistory is true and hydrates cwd and title', async () => {
    const brainDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sentai-brain-ff-'));
    const events = [];
    const watcher = createBrainWatcher({
      brainDir,
      skipInitialHistory: true,
      onEvent: async (e) => events.push(e),
      onSession: () => {}
    });
    try {
      const sid = '33333333-3333-3333-3333-333333333333';
      const firstLine = JSON.stringify({
        step_index: 0,
        type: 'USER_INPUT',
        content: 'Active Workspaces:\n- D:\\AI\\Repos_Tools\\sentai-studio\n<USER_REQUEST>Initial title</USER_REQUEST>'
      }) + '\n';
      const filler = JSON.stringify({
        step_index: 1,
        type: 'GENERIC',
        status: 'DONE',
        content: 'x'.repeat(5000)
      }) + '\n';
      const file = makeTranscript(brainDir, sid, firstLine + filler);
      await watcher.scan();
      assert.equal(events.length, 0);
      const rec = watcher.getSessions().get(sid);
      assert.ok(rec);
      assert.equal(rec.cwd, path.normalize('D:\\AI\\Repos_Tools\\sentai-studio'));
      assert.equal(rec.title, 'Initial title');

      fs.appendFileSync(file, JSON.stringify({ step_index: 2, type: 'USER_INPUT', content: '<USER_REQUEST>Live update</USER_REQUEST>' }) + '\n');
      await watcher.scan();
      assert.equal(events.length, 1);
      assert.equal(events[0].prompt, 'Live update');
      assert.equal(events[0].cwd, path.normalize('D:\\AI\\Repos_Tools\\sentai-studio'));
    } finally {
      watcher.stop();
      fs.rmSync(brainDir, { recursive: true, force: true });
    }
  });

  test('attaches token usage only to the first tool_start in a multi-tool PLANNER_RESPONSE', async () => {
    const brainDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sentai-brain-usage-'));
    const events = [];
    const watcher = createBrainWatcher({
      brainDir,
      onEvent: async (e) => events.push(e),
      onSession: () => {}
    });
    try {
      makeTranscript(
        brainDir,
        '44444444-4444-4444-4444-444444444444',
        JSON.stringify({
          step_index: 0,
          type: 'PLANNER_RESPONSE',
          model: 'gemini-2.5-pro',
          input_tokens: 1500,
          cache_read_tokens: 300,
          output_tokens: 120,
          tool_calls: [
            { name: 'read_file', args: { Path: 'D:\\proj\\a.js' } },
            { name: 'read_file', args: { Path: 'D:\\proj\\b.js' } },
            { name: 'run_command', args: { CommandLine: 'npm test' } }
          ]
        }) + '\n'
      );
      await watcher.scan();
      assert.equal(events.length, 3);
      assert.equal(events[0].event, 'tool_start');
      assert.deepEqual(events[0].usage, {
        model: 'gemini-2.5-pro',
        in: 1500,
        cacheRead: 300,
        out: 120
      });
      assert.equal(events[1].event, 'tool_start');
      assert.equal(events[1].usage, undefined);
      assert.equal(events[2].event, 'tool_start');
      assert.equal(events[2].usage, undefined);
    } finally {
      watcher.stop();
      fs.rmSync(brainDir, { recursive: true, force: true });
    }
  });

  test('does not evict tracked sessions on non-ENOENT readdir error', async () => {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'sentai-brain-err-'));
    const brainDir = path.join(tmpRoot, 'brain');
    const backupDir = path.join(tmpRoot, 'brain-backup');
    const events = [];
    const sessionUpdates = [];
    const errors = [];
    const watcher = createBrainWatcher({
      brainDir,
      onEvent: async (e) => events.push(e),
      onSession: (rec) => sessionUpdates.push(rec),
      onError: (err) => errors.push(err)
    });
    try {
      const sid = '55555555-5555-5555-5555-555555555555';
      const file = makeTranscript(
        brainDir,
        sid,
        JSON.stringify({ step_index: 0, type: 'USER_INPUT', content: '<USER_REQUEST>Stay alive</USER_REQUEST>' }) + '\n'
      );
      await watcher.scan();
      assert.equal(watcher.getSessions().size, 1);
      assert.equal(events.length, 1);

      // Replace brainDir directory with a regular file so readdir fails with ENOTDIR
      fs.renameSync(brainDir, backupDir);
      fs.writeFileSync(brainDir, 'not-a-directory', 'utf8');

      const processedOnErr = await watcher.scan();
      assert.equal(processedOnErr, 0);
      assert.equal(errors.length, 1);
      assert.equal(watcher.getSessions().size, 1);
      assert.equal(watcher.getSessions().has(sid), true);
      assert.equal(sessionUpdates.some((rec) => rec.evicted === true), false);

      // Restore directory and verify incremental offset & lastStepSeen were preserved
      fs.rmSync(brainDir, { force: true });
      fs.renameSync(backupDir, brainDir);
      fs.appendFileSync(
        file,
        JSON.stringify({ step_index: 1, type: 'USER_INPUT', content: '<USER_REQUEST>Continued</USER_REQUEST>' }) + '\n'
      );
      await watcher.scan();
      assert.equal(events.length, 2);
      assert.equal(events[1].prompt, 'Continued');
    } finally {
      watcher.stop();
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });
});
