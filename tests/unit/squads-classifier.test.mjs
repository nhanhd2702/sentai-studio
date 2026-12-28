import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { RANGERS, loadSquadConfig, classifySquad, classifyTool, classifySubagent } from '../../server/squads/classifier.mjs';

describe('squads & 5-ranger classifier', () => {
  test('RANGERS exposes exact hex colors and zones from spec', () => {
    assert.equal(RANGERS.alpha.color, '#00ACC1');
    assert.equal(RANGERS.alpha.zone, 'SecretaryHub');
    assert.equal(RANGERS.red.color, '#E53935');
    assert.equal(RANGERS.red.zone, 'WorkDesks');
    assert.equal(RANGERS.blue.color, '#1E88E5');
    assert.equal(RANGERS.blue.zone, 'WorkDesks');
    assert.equal(RANGERS.yellow.color, '#FDD835');
    assert.equal(RANGERS.yellow.zone, 'ResearchZone');
    assert.equal(RANGERS.green.color, '#43A047');
    assert.equal(RANGERS.green.zone, 'ServerZone');
    assert.equal(RANGERS.pink.color, '#EC407A');
    assert.equal(RANGERS.pink.zone, 'WorkDesks');
  });

  test('loadSquadConfig falls back safely when data/squads.json is missing, invalid, or non-array', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sentai-squads-'));
    try {
      const rulesMissing = loadSquadConfig(dir);
      assert.ok(Array.isArray(rulesMissing) && rulesMissing.length >= 2);
      assert.deepEqual(classifySquad('D:\\AI\\Repos_Tools\\sentai-studio', rulesMissing), {
        id: 'dev',
        label: 'DEV',
        color: '#1E88E5',
      });
      assert.deepEqual(classifySquad('D:\\AI\\Repos_Tools\\video_studio_template', rulesMissing), {
        id: 'content',
        label: 'CONTENT',
        color: '#FB8C00',
      });
      assert.deepEqual(classifySquad('D:\\Temp\\cleanup_disk', rulesMissing), {
        id: 'support',
        label: 'SUPPORT',
        color: '#8E24AA',
      });

      fs.writeFileSync(path.join(dir, 'squads.json'), '{not-valid-json', 'utf8');
      const rulesCorrupt = loadSquadConfig(dir);
      assert.equal(classifySquad('D:\\AI\\Repos_Tools\\Content-Manager', rulesCorrupt).id, 'content');

      fs.writeFileSync(path.join(dir, 'squads.json'), '[]', 'utf8');
      const rulesEmpty = loadSquadConfig(dir);
      assert.equal(classifySquad('D:\\AI\\Repos_Tools\\antigravity-app', rulesEmpty).id, 'dev');

      fs.writeFileSync(path.join(dir, 'squads.json'), '{"id":"dev"}', 'utf8');
      const rulesObject = loadSquadConfig(dir, path.join(dir, 'nonexistent-default.json'));
      assert.equal(classifySquad('D:\\AI\\Repos_Tools\\thansohoc-cli', rulesObject).id, 'content');
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  test('classifySquad prioritizes explicit dev, then content, before package.json/.git markers', () => {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'squad-cwd-'));
    const rules = loadSquadConfig(tmpRoot);
    try {
      const remotionDir = path.join(tmpRoot, 'my-remotion-project');
      fs.mkdirSync(remotionDir, { recursive: true });
      fs.writeFileSync(path.join(remotionDir, 'package.json'), '{}', 'utf8');
      assert.equal(classifySquad(remotionDir, rules).id, 'content');

      const genericDevDir = path.join(tmpRoot, 'misc-workspace');
      fs.mkdirSync(genericDevDir, { recursive: true });
      fs.writeFileSync(path.join(genericDevDir, 'package.json'), '{}', 'utf8');
      assert.equal(classifySquad(genericDevDir, rules).id, 'dev');

      const gitDevDir = path.join(tmpRoot, 'plain-repo');
      fs.mkdirSync(path.join(gitDevDir, '.git'), { recursive: true });
      assert.equal(classifySquad(gitDevDir, rules).id, 'dev');

      const plainSupportDir = path.join(tmpRoot, 'notes-folder');
      fs.mkdirSync(plainSupportDir, { recursive: true });
      assert.equal(classifySquad(plainSupportDir, rules).id, 'support');

      assert.equal(classifySquad('C:\\Users\\Admin\\AppData\\Local\\Temp\\cleanup_disk', rules).id, 'support');
      assert.equal(classifySquad('D:\\AI\\Repos_Tools\\sentai-studio', rules).id, 'dev');
      assert.equal(classifySquad('D:\\Projects\\capcut-automation', rules).id, 'content');
      assert.equal(classifySquad('D:\\Projects\\moneyprinter', rules).id, 'content');
      assert.equal(classifySquad('D:\\Projects\\my-api-service', rules).id, 'dev');
      assert.equal(classifySquad('', rules).id, 'support');
    } finally {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });

  test('classifyTool maps Antigravity tools to the right Ranger, type, zone, and file', () => {
    assert.equal(classifyTool('exit_plan_mode').ranger, 'red');
    assert.equal(classifyTool('enter_plan_mode').type, 'plan');
    assert.equal(classifyTool('update_steps').ranger, 'red');
    assert.equal(classifyTool('brainstorming').zone, 'WorkDesks');
    assert.equal(classifyTool('ask_question').ranger, 'red');

    assert.equal(classifyTool('edit_file', { Path: 'src/app.js' }).ranger, 'blue');
    assert.equal(classifyTool('edit_file', { Path: 'src/app.js' }).type, 'edit');
    assert.equal(classifyTool('write_file', { Path: 'src/a.js' }).file, 'src/a.js');
    assert.equal(classifyTool('write_to_file', { TargetFile: 'src/b.js' }).file, 'src/b.js');
    assert.equal(classifyTool('replace_file_content', { AbsolutePath: 'src/c.js' }).ranger, 'blue');
    assert.equal(classifyTool('multi_replace_file_content', { path: 'src/d.js' }).file, 'src/d.js');

    assert.equal(classifyTool('read_file', { Path: 'README.md' }).ranger, 'yellow');
    assert.equal(classifyTool('view_file', { AbsolutePath: 'README.md' }).file, 'README.md');
    assert.equal(classifyTool('search_web', { query: 'threejs' }).zone, 'ResearchZone');
    assert.equal(classifyTool('grep_search', { Query: 'RANGERS' }).type, 'read');
    assert.equal(classifyTool('find_by_name', { SearchDirectory: 'server' }).ranger, 'yellow');
    assert.equal(classifyTool('list_dir', { DirectoryPath: 'server' }).ranger, 'yellow');

    assert.equal(classifyTool('run_command', { CommandLine: 'npm run build' }).ranger, 'green');
    assert.equal(classifyTool('run_command', { CommandLine: 'npm run build' }).type, 'cmd');
    assert.equal(classifyTool('run_command', { CommandLine: 'npm run build' }).zone, 'ServerZone');

    for (const testCmd of [
      'npm test',
      'pnpm test',
      'yarn test',
      'node --test tests/unit/squads-classifier.test.mjs',
      'pytest -q',
      'npx vitest run',
      'npx playwright test',
      'npx jest',
    ]) {
      const res = classifyTool('run_command', { CommandLine: testCmd });
      assert.equal(res.ranger, 'pink', `expected pink for: ${testCmd}`);
      assert.equal(res.type, 'review');
      assert.equal(res.zone, 'WorkDesks');
    }
  });

  test('classifySubagent assigns role colors', () => {
    assert.equal(classifySubagent('research', 'Codebase Researcher'), 'yellow');
    assert.equal(classifySubagent('explore', 'Repo Explorer'), 'yellow');
    assert.equal(classifySubagent('search', 'Docs Finder'), 'yellow');
    assert.equal(classifySubagent('research', 'Phase 1 Code Reviewer'), 'pink');
    assert.equal(classifySubagent('qa', 'QA Engineer'), 'pink');
    assert.equal(classifySubagent('test', 'Integration Tester'), 'pink');
    assert.equal(classifySubagent('audit', 'Security Audit'), 'pink');
    assert.equal(classifySubagent('self', 'Lead Architect'), 'red');
    assert.equal(classifySubagent('planner', 'Sprint Plan'), 'red');
    assert.equal(classifySubagent('design', 'System Designer'), 'red');
    assert.equal(classifySubagent('devops', 'CI Runner'), 'green');
    assert.equal(classifySubagent('build', 'Video Render Worker'), 'green');
    assert.equal(classifySubagent('self', 'Backend Developer'), 'blue');
    assert.equal(classifySubagent(), 'blue');
  });
});
