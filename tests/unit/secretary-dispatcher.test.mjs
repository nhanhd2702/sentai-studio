import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  buildCliArgs,
  buildHandoffPrompt,
  defaultRunCli,
  loadBridgeConfig,
  createDispatcher,
} from '../../server/secretary/dispatcher.mjs';

function makeTempDir(prefix = 'sentai-dispatcher-') {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

describe('Alpha secretary 3-tier Antigravity dispatcher', () => {
  test('buildHandoffPrompt formats workspace, Ranger role label, Squad label, and prompt', () => {
    const prompt = buildHandoffPrompt({
      prompt: 'Implement PIN middleware and unit tests',
      workspace: 'D:\\AI\\Repos_Tools\\sentai-studio',
      ranger: 'pink',
      squad: { id: 'dev', label: 'DEV', color: '#1E88E5' },
    });

    assert.match(prompt, /Workspace:\s*D:\\AI\\Repos_Tools\\sentai-studio/);
    assert.match(prompt, /Ranger:\s*Pink \(Reviewer\)/);
    assert.match(prompt, /Squad:\s*DEV/);
    assert.ok(prompt.includes('Implement PIN middleware and unit tests'));

    const minimal = buildHandoffPrompt({
      prompt: 'Quick note check',
      ranger: 'red',
    });
    assert.equal(/Workspace:/i.test(minimal), false);
    assert.equal(/Squad:/i.test(minimal), false);
    assert.match(minimal, /Ranger:\s*Red \(Planner\)/);
    assert.ok(minimal.includes('Quick note check'));
  });

  test('loadBridgeConfig prefers env vars, falls back to bridge.json, and degrades safely on corrupt files', () => {
    const dir = makeTempDir();
    try {
      // Missing file + empty env -> null
      assert.equal(loadBridgeConfig(dir, {}), null);

      // Corrupt JSON -> null (never throws)
      fs.writeFileSync(path.join(dir, 'bridge.json'), '{not-valid-json', 'utf8');
      assert.equal(loadBridgeConfig(dir, {}), null);

      // Wrong shape / missing fields -> null
      fs.writeFileSync(path.join(dir, 'bridge.json'), JSON.stringify({ address: '127.0.0.1:42000' }), 'utf8');
      assert.equal(loadBridgeConfig(dir, {}), null);

      fs.writeFileSync(path.join(dir, 'bridge.json'), '["array"]', 'utf8');
      assert.equal(loadBridgeConfig(dir, {}), null);

      // Valid bridge.json -> loaded
      fs.writeFileSync(
        path.join(dir, 'bridge.json'),
        JSON.stringify({ address: '127.0.0.1:42000', csrfToken: 'file-csrf-123' }),
        'utf8'
      );
      assert.deepEqual(loadBridgeConfig(dir, {}), {
        address: '127.0.0.1:42000',
        csrfToken: 'file-csrf-123',
      });

      // Env vars override bridge.json
      assert.deepEqual(
        loadBridgeConfig(dir, {
          ANTIGRAVITY_LS_ADDRESS: '127.0.0.1:43000',
          ANTIGRAVITY_CSRF_TOKEN: 'env-csrf-999',
        }),
        {
          address: '127.0.0.1:43000',
          csrfToken: 'env-csrf-999',
        }
      );

      // Partial env falls back to bridge.json cleanly
      assert.deepEqual(
        loadBridgeConfig(dir, { ANTIGRAVITY_LS_ADDRESS: '127.0.0.1:43000' }),
        {
          address: '127.0.0.1:42000',
          csrfToken: 'file-csrf-123',
        }
      );
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  test('Tier 1 (local_api): dispatches via fetchFn using env or bridge.json and returns active status', async () => {
    const dir = makeTempDir();
    try {
      fs.writeFileSync(
        path.join(dir, 'bridge.json'),
        JSON.stringify({ address: '127.0.0.1:42100', csrfToken: 'tok-abc' }),
        'utf8'
      );

      const calls = [];
      const fetchFn = async (url, init) => {
        calls.push({ url, init });
        return {
          ok: true,
          status: 200,
          async json() {
            return { conversationId: 'conv-tier1-001' };
          },
        };
      };

      let cliCalled = false;
      const dispatcher = createDispatcher({
        dataDir: dir,
        env: {},
        fetchFn,
        runCli: async () => {
          cliCalled = true;
          return { ok: true };
        },
      });

      const task = {
        prompt: 'Build Kanban board view',
        workspace: 'D:\\AI\\Repos_Tools\\sentai-studio',
        ranger: 'blue',
        squad: { id: 'dev', label: 'DEV' },
      };

      const res = await dispatcher.dispatch(task);
      assert.equal(cliCalled, false);
      assert.equal(calls.length, 1);
      assert.equal(calls[0].url, 'http://127.0.0.1:42100/product.v1.ConversationService/CreateConversation');
      assert.equal(calls[0].init.method, 'POST');
      assert.equal(calls[0].init.headers['Content-Type'], 'application/json');
      assert.equal(calls[0].init.headers['x-codeium-csrf-token'], 'tok-abc');
      assert.ok(calls[0].init.signal instanceof AbortSignal);

      const parsedBody = JSON.parse(calls[0].init.body);
      assert.equal(parsedBody.workspace, 'D:\\AI\\Repos_Tools\\sentai-studio');
      assert.ok(parsedBody.prompt.includes('Build Kanban board view'));

      assert.equal(res.ok, true);
      assert.equal(res.tier, 'local_api');
      assert.equal(res.status, 'active');
      assert.equal(res.conversationId, 'conv-tier1-001');
      assert.ok(res.handoffPrompt.includes('Ranger: Blue (Builder)'));

      // Preserves explicit https:// address from env and accepts `id` fallback
      const httpsDispatcher = createDispatcher({
        dataDir: dir,
        env: {
          ANTIGRAVITY_LS_ADDRESS: 'https://127.0.0.1:4443/',
          ANTIGRAVITY_CSRF_TOKEN: 'tok-https',
        },
        fetchFn: async (url) => {
          calls.push({ url });
          return {
            ok: true,
            status: 200,
            async json() {
              return { id: 'conv-id-fallback' };
            },
          };
        },
        runCli: async () => ({ ok: false }),
      });

      const httpsRes = await httpsDispatcher.dispatch({ prompt: 'Plan phase 2', ranger: 'red' });
      assert.equal(calls[1].url, 'https://127.0.0.1:4443/product.v1.ConversationService/CreateConversation');
      assert.equal(httpsRes.tier, 'local_api');
      assert.equal(httpsRes.conversationId, 'conv-id-fallback');
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  test('Tier 2 (cli): falls through to agy CLI when Tier 1 is absent or fails', async () => {
    const dir = makeTempDir();
    try {
      // Case A: no bridge config -> goes straight to Tier 2
      const cliCalls = [];
      const dispatcherNoBridge = createDispatcher({
        dataDir: dir,
        env: {},
        fetchFn: async () => {
          throw new Error('should not call fetch without config');
        },
        runCli: async (task, handoffPrompt) => {
          cliCalls.push({ task, handoffPrompt });
          return { ok: true, conversationId: 'conv-cli-77' };
        },
      });

      const resA = await dispatcherNoBridge.dispatch({
        prompt: 'Research quota logs',
        workspace: 'D:\\AI\\Repos_Tools\\sentai-studio',
        ranger: 'yellow',
        squad: { id: 'dev', label: 'DEV' },
      });

      assert.equal(cliCalls.length, 1);
      assert.equal(resA.ok, true);
      assert.equal(resA.tier, 'cli');
      assert.equal(resA.status, 'active');
      assert.equal(resA.conversationId, 'conv-cli-77');
      assert.ok(resA.handoffPrompt.includes('Research quota logs'));

      // Case B: Tier 1 returns HTTP 500 -> falls through to Tier 2
      const dispatcherHttpErr = createDispatcher({
        dataDir: dir,
        env: {
          ANTIGRAVITY_LS_ADDRESS: '127.0.0.1:42000',
          ANTIGRAVITY_CSRF_TOKEN: 'tok-1',
        },
        fetchFn: async () => ({
          ok: false,
          status: 500,
          async json() {
            return {};
          },
        }),
        runCli: async () => ({ ok: true }),
      });

      const resB = await dispatcherHttpErr.dispatch({ prompt: 'Run build check', ranger: 'green' });
      assert.equal(resB.ok, true);
      assert.equal(resB.tier, 'cli');
      assert.equal(resB.status, 'active');
      assert.equal(resB.conversationId, undefined);

      // Case C: Tier 1 throws network error -> falls through to Tier 2
      const dispatcherNetErr = createDispatcher({
        dataDir: dir,
        env: {
          ANTIGRAVITY_LS_ADDRESS: '127.0.0.1:42000',
          ANTIGRAVITY_CSRF_TOKEN: 'tok-1',
        },
        fetchFn: async () => {
          throw new Error('ECONNREFUSED');
        },
        runCli: async () => ({ ok: true, conversationId: 'conv-cli-recover' }),
      });

      const resC = await dispatcherNetErr.dispatch({ prompt: 'Audit routes', ranger: 'pink' });
      assert.equal(resC.ok, true);
      assert.equal(resC.tier, 'cli');
      assert.equal(resC.status, 'active');
      assert.equal(resC.conversationId, 'conv-cli-recover');
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  test('Tier 3 (handoff): returns queued handoffPrompt without throwing when Tier 1 and Tier 2 fail', async () => {
    const dir = makeTempDir();
    try {
      // Corrupt bridge.json + rejecting CLI -> still resolves cleanly with Tier 3 handoff
      fs.writeFileSync(path.join(dir, 'bridge.json'), '{corrupt json!!!', 'utf8');

      const dispatcher = createDispatcher({
        dataDir: dir,
        env: {},
        fetchFn: async () => {
          throw new Error('fetch should not run');
        },
        runCli: async () => {
          throw new Error('spawn agy ENOENT');
        },
      });

      const res = await dispatcher.dispatch({
        prompt: 'Render TikTok video clip',
        workspace: 'D:\\Projects\\remotion-shorts',
        ranger: 'green',
        squad: { id: 'content', label: 'CONTENT' },
      });

      assert.equal(res.ok, true);
      assert.equal(res.tier, 'handoff');
      assert.equal(res.status, 'queued');
      assert.equal(res.error, 'spawn agy ENOENT');
      assert.ok(res.handoffPrompt.includes('D:\\Projects\\remotion-shorts'));
      assert.ok(res.handoffPrompt.includes('Green (Operator)'));
      assert.ok(res.handoffPrompt.includes('CONTENT'));
      assert.ok(res.handoffPrompt.includes('Render TikTok video clip'));
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  test('buildCliArgs orders flags before --print=<prompt> and defaultRunCli parses JSON stdout via injected execFileFn', async () => {
    const prompt = 'Workspace: D:\\AI\\Repos_Tools\\sentai-studio\nRanger: Blue (Builder)\n\nFix routing';
    const ws = 'D:\\AI\\Repos_Tools\\sentai-studio';

    assert.deepEqual(buildCliArgs({ workspace: ws }, prompt), [
      '--output-format',
      'json',
      '--add-dir',
      ws,
      `--print=${prompt}`,
    ]);
    assert.deepEqual(buildCliArgs({}, prompt), [
      '--output-format',
      'json',
      `--print=${prompt}`,
    ]);

    const invocations = [];
    const okRes = await defaultRunCli({ workspace: ws }, prompt, (cmd, args, opts, cb) => {
      invocations.push({ cmd, args, opts });
      cb(null, JSON.stringify({ conversationId: 'conv-agy-42' }), '');
    });

    assert.equal(invocations.length, 1);
    assert.equal(invocations[0].cmd, 'agy');
    assert.deepEqual(invocations[0].args, [
      '--output-format',
      'json',
      '--add-dir',
      ws,
      `--print=${prompt}`,
    ]);
    assert.equal(invocations[0].args.at(-1), `--print=${prompt}`);
    assert.equal(invocations[0].opts.timeout, 10_000);
    assert.equal(invocations[0].opts.windowsHide, true);
    assert.deepEqual(okRes, { ok: true, conversationId: 'conv-agy-42' });

    const nonJsonRes = await defaultRunCli({}, prompt, (_cmd, _args, _opts, cb) => {
      cb(null, 'not-json-output', '');
    });
    assert.deepEqual(nonJsonRes, { ok: true });

    const errRes = await defaultRunCli({}, prompt, (_cmd, _args, _opts, cb) => {
      cb(new Error('exit 1'), '', 'agy error stderr');
    });
    assert.deepEqual(errRes, { ok: false, error: 'agy error stderr' });
  });

  test('Tier 1 (local_api): HTTP 200 with invalid/throwing JSON body still succeeds without falling through to Tier 2', async () => {
    const dir = makeTempDir();
    try {
      let cliCalled = false;
      const dispatcher = createDispatcher({
        dataDir: dir,
        env: {
          ANTIGRAVITY_LS_ADDRESS: '127.0.0.1:42100',
          ANTIGRAVITY_CSRF_TOKEN: 'tok-abc',
        },
        fetchFn: async () => ({
          ok: true,
          status: 200,
          async json() {
            throw new SyntaxError('Unexpected end of JSON input');
          },
        }),
        runCli: async () => {
          cliCalled = true;
          return { ok: true, conversationId: 'should-not-run' };
        },
      });

      const res = await dispatcher.dispatch({
        prompt: 'Verify empty 200 body handling',
        workspace: 'D:\\AI\\Repos_Tools\\sentai-studio',
        ranger: 'blue',
      });

      assert.equal(cliCalled, false);
      assert.equal(res.ok, true);
      assert.equal(res.tier, 'local_api');
      assert.equal(res.status, 'active');
      assert.equal(res.conversationId, undefined);
      assert.ok(res.handoffPrompt.includes('Verify empty 200 body handling'));
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
