// launch.sh is the sole entry point for both hosts and holds the trickiest
// logic in the repo (env sourcing, identity precedence, vault injection).
// These tests exist because it shipped a defect that repointed the hub off
// toak.me for anyone whose env file set TOAK_SUPABASE_URL.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, mkdirSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { launchWithStubNode, launchForReal, FAKE_ENVOAK, REPO_ROOT } from './helpers.js';

const NO_VAULT = { ENVOAK_BIN: '/nonexistent/envoak' };

function envFile(contents, { dirName = 'toak-env' } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'toak-test-'));
  const sub = join(dir, dirName);
  mkdirSync(sub, { recursive: true });
  const file = join(sub, 'env');
  writeFileSync(file, contents);
  return file;
}

describe('launch.sh — hub URL', () => {
  test('leaves TOAK_API_URL unset so the server applies its https://toak.me default', async () => {
    const { env } = await launchWithStubNode({
      TOAK_ENV_FILE: envFile('TOAK_SUPABASE_URL=https://project.supabase.co\n'),
      ...NO_VAULT,
    });
    // Regression: this used to be `${TOAK_API_URL:-$TOAK_SUPABASE_URL}`, which
    // silently pointed approvals at the Supabase domain.
    assert.equal(env.TOAK_API_URL, '__UNSET__');
    assert.equal(env.TOAK_SUPABASE_URL, 'https://project.supabase.co');
  });

  test('an explicit TOAK_API_URL is still honoured', async () => {
    const { env } = await launchWithStubNode({
      TOAK_API_URL: 'https://staging.toak.me',
      TOAK_ENV_FILE: envFile('TOAK_SUPABASE_URL=https://project.supabase.co\n'),
      ...NO_VAULT,
    });
    assert.equal(env.TOAK_API_URL, 'https://staging.toak.me');
  });

  test('an env-file TOAK_API_URL is still honoured', async () => {
    const { env } = await launchWithStubNode({
      TOAK_ENV_FILE: envFile(
        'TOAK_SUPABASE_URL=https://project.supabase.co\nTOAK_API_URL=https://self-hosted.example\n',
      ),
      ...NO_VAULT,
    });
    assert.equal(env.TOAK_API_URL, 'https://self-hosted.example');
  });

  test('the real server reports the toak.me hub when only Supabase is configured', async () => {
    const { stderr } = await launchForReal({
      TOAK_ENV_FILE: envFile('TOAK_SUPABASE_URL=https://project.supabase.co\n'),
      TOAK_API_URL: '',
      HUB_URL: '',
      ...NO_VAULT,
    });
    assert.match(stderr, /Hub URL: https:\/\/toak\.me/);
    assert.doesNotMatch(stderr, /Hub URL: https:\/\/project\.supabase\.co/);
  });
});

describe('launch.sh — identity precedence', () => {
  // Documented order: envoak label > host-supplied TOAK_AGENT_ID > env file.
  test('a host-supplied TOAK_AGENT_ID beats the env file', async () => {
    const { env } = await launchWithStubNode({
      TOAK_AGENT_ID: 'host-supplied',
      TOAK_ENV_FILE: envFile('TOAK_AGENT_ID=from-env-file\n'),
      ...NO_VAULT,
    });
    assert.equal(env.TOAK_AGENT_ID, 'host-supplied');
  });

  test('the env file supplies the id when the host does not', async () => {
    const { env } = await launchWithStubNode({
      TOAK_AGENT_ID: '',
      TOAK_ENV_FILE: envFile('TOAK_AGENT_ID=from-env-file\n'),
      ...NO_VAULT,
    });
    assert.equal(env.TOAK_AGENT_ID, 'from-env-file');
  });
});

describe('launch.sh — graceful degradation', () => {
  test('a missing env file still starts the server', async () => {
    const { env, argv } = await launchWithStubNode({
      TOAK_ENV_FILE: join(tmpdir(), 'toak-does-not-exist', 'env'),
      ...NO_VAULT,
    });
    assert.deepEqual(argv, ['serve']);
    assert.equal(env.TOAK_API_URL, '__UNSET__');
  });

  // 0.2.62 (tk-swovok): the launcher used to fetch a service-role key from the
  // vault, which put a key that bypasses row-level security into every agent's
  // environment. A WORKING vault is the case that matters: with a broken one the
  // key is absent whether or not the fetch is still there.
  test('a working vault is never asked for a Supabase service key', async () => {
    const { env, argv, stderr } = await launchWithStubNode({
      TOAK_ENV_FILE: envFile(''),
      ENVOAK_BIN: FAKE_ENVOAK,
      TOAK_VAULT_PROJECT: 'other_project',
      TOAK_VAULT_SECRET: 'OTHER_SECRET',
    });
    assert.deepEqual(argv, ['serve']);
    assert.equal(env.TOAK_SUPABASE_SERVICE_KEY, '__UNSET__');
    assert.doesNotMatch(stderr, /vault|SERVICE_KEY/i);
  });

  test('no vault at all starts the server without a warning', async () => {
    const { env, argv, stderr } = await launchWithStubNode({ TOAK_ENV_FILE: envFile(''), ...NO_VAULT });
    assert.deepEqual(argv, ['serve']);
    assert.equal(env.TOAK_SUPABASE_SERVICE_KEY, '__UNSET__');
    assert.doesNotMatch(stderr, /vault|SERVICE_KEY/i);
  });

  test('an already-set key reaches the server untouched (the server decides whether to refuse it)', async () => {
    const { env } = await launchWithStubNode({
      TOAK_ENV_FILE: envFile(''),
      TOAK_SUPABASE_SERVICE_KEY: 'preset-key',
      ENVOAK_BIN: FAKE_ENVOAK,
    });
    assert.equal(env.TOAK_SUPABASE_SERVICE_KEY, 'preset-key');
  });

  test('an env-file path containing spaces is sourced correctly', async () => {
    const { env } = await launchWithStubNode({
      TOAK_ENV_FILE: envFile('TOAK_AGENT_ID=spaced-path-agent\n', { dirName: 'dir with spaces' }),
      TOAK_AGENT_ID: '',
      ...NO_VAULT,
    });
    assert.equal(env.TOAK_AGENT_ID, 'spaced-path-agent');
  });
});

describe('launch.sh — packaging', () => {
  test('is executable', () => {
    const mode = statSync(join(REPO_ROOT, 'launch.sh')).mode;
    assert.ok(mode & 0o111, 'launch.sh must carry the executable bit for MCP hosts to run it');
  });

  test('execs the server with the serve subcommand', async () => {
    const { argv } = await launchWithStubNode({ TOAK_ENV_FILE: envFile(''), ...NO_VAULT });
    assert.deepEqual(argv, ['serve']);
  });
});
