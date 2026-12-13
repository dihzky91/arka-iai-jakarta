/* B1 fixture replay and read-only staging evidence. Run from repository root. */
const assert = require('node:assert/strict');
const {execFile} = require('node:child_process');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const {parseEnv, promisify, stripVTControlCharacters} = require('node:util');
const { Client } = require('pg');

const baselineRef = '91ab62130f20a53ecc6edb4922f3a55eed03e89b';
const baselineHash = 'a36dc6b698f77038c60e972d19f7a055d1e0c827c1bf5cd62d823e823e4383a5';
const stagingEndpointHash = '0dbab6a3ca9005e14654ca8c9d6ec97a3fdb5b10c375614de3bb04cf574a21bb';
const documents = 'docs/planned/attendance-simplification/execution';
const migrationsPath = 'drizzle/migrations';
const fixture = 'b1-fixture-bootstrap';
const [mode, outputDir] = process.argv.slice(2);
const sha = (value) => createHash('sha256').update(value).digest('hex');
const write = (file, content) => fs.writeFileSync(path.join(outputDir, file), content, {mode: 0o600});
const read = (file) => fs.readFileSync(path.join(outputDir, file), 'utf8');
const safeCodes = new Set(['EACCES','EPERM','ENOTFOUND','ETIMEDOUT','ECONNREFUSED','ECONNRESET','28P01','42501','42P01','42703','57014','55P03','42601','23502','23505','ENODATA','B1_ARCHIVE_TLS','B1_ARCHIVE_CONNECTION','B1_ARCHIVE_SNAPSHOT','B1_ARCHIVE_CHILD']);

function log(step, exitCode, started, details = {}) {
  console.log(JSON.stringify({mode, step, utc: new Date().toISOString(), durationMs: Date.now() - started, exitCode, ...details}));
}

async function step(name, run) {
  const started = Date.now();
  try {
    const details = await run();
    log(name, 0, started, details);
    return details;
  } catch (error) {
    log(name, 1, started, {code: safeCodes.has(error.code) ? error.code : 'guard_or_assertion_failed'});
    throw error;
  }
}

function migrations() {
  const report = fs.readFileSync(path.join(documents, 'B1_REPORT.md'), 'utf8');
  const files = fs.readdirSync(migrationsPath).filter((name) => /^008[4-9]_.*\.sql$/.test(name)).sort();
  assert.deepEqual(files.map((name) => name.slice(0, 4)), ['0084','0085','0086','0087','0088','0089']);
  return files.map((name) => {
    const sql = fs.readFileSync(path.join(migrationsPath, name), 'utf8').replace(/\r\n/g, '\n');
    const hash = report.split('\n').find((line) => line.includes(name))?.match(/[a-f0-9]{64}/)?.[0];
    assert.equal(sha(sql), hash);
    return {key: name.slice(0, -4), sql, hash};
  });
}

async function transaction(client, start, run, finish = 'COMMIT') {
  await client.query(start);
  try {
    await client.query("SET LOCAL search_path = public, pg_catalog; SET LOCAL statement_timeout='30s'; SET LOCAL lock_timeout='5s'");
    const result = await run();
    await client.query(finish);
    return result;
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  }
}

async function snapshot(client, file) {
  const document = fs.readFileSync(path.join(documents, 'B1_FOLLOWUP.md'), 'utf8');
  const sql = document.match(/BEGIN READ ONLY;\s*SET LOCAL search_path = pg_catalog;[\s\S]*?ROLLBACK;/)?.[0];
  assert(sql);
  const commands = await client.query(sql);
  const entries = commands.find(({command}) => command === 'SELECT').rows.map(({entry}) => entry);
  const content = entries.join('\n');
  write(file, content);
  return {entries: entries.length, sha256: sha(content)};
}

function guardLocal() {
  const url = new URL(process.env.B1_REPLAY_DATABASE_URL);
  assert(url.protocol === 'postgresql:' && url.hostname === '127.0.0.1' && url.pathname === '/arka_b1_replay');
  assert(!url.search && !url.hash);
  return url;
}

function stagingUrl(pooled) {
  const env = parseEnv(fs.readFileSync('.env.local', 'utf8'));
  const url = new URL(env.B1_STAGING_DATABASE_URL);
  const runtime = new URL(process.env.DATABASE_URL ?? env.DATABASE_URL);
  assert(url.protocol === 'postgresql:' && url.pathname === '/neondb');
  assert(!url.port || url.port === '5432');
  assert(!url.hash && ['require','verify-full'].includes(url.searchParams.get('sslmode')));
  assert.equal(sha(url.hostname), stagingEndpointHash);
  assert.notEqual(runtime.hostname.replace(/-pooler(?=\.)/, ''), url.hostname);
  url.searchParams.set('sslmode', 'verify-full');
  if (pooled) url.hostname = url.hostname.replace('.', '-pooler.');
  return url;
}

function clientOptions(url) {
  return {connectionString:url.toString(), connectionTimeoutMillis:8000, application_name:'arka-b1-review-rehearsal'};
}

function postgresTool(name, args, url) {
  const bin = process.env.B1_PG_BIN;
  assert(bin);
  const filename = path.join(path.resolve(bin), name + (process.platform === 'win32' ? '.exe' : ''));
  const env = {
    ...Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^PG/i.test(key))),
    PGHOST:url.hostname, PGPORT:url.port || '5432',
    PGDATABASE:url.pathname.slice(1), PGUSER:decodeURIComponent(url.username),
    PGPASSWORD:decodeURIComponent(url.password),
    PGSSLMODE:url.hostname === '127.0.0.1' ? 'disable' : 'verify-full',
    PGCONNECT_TIMEOUT:'8',
  };
  if (url.hostname !== '127.0.0.1') {
    // Use Node's bundled public roots for the portable libpq Windows build.
    env.PGSSLROOTCERT = path.resolve(outputDir, 'public-ca.pem');
    write('public-ca.pem', require('node:tls').rootCertificates.join('\n') + '\n');
  }
  return promisify(execFile)(filename, args, {env}).catch((error) => {
    const stderr = String(error.stderr || '');
    if (/certificate|SSL error|TLS/i.test(stderr)) error.code = 'B1_ARCHIVE_TLS';
    else if (/connection to server|could not connect|password authentication/i.test(stderr)) error.code = 'B1_ARCHIVE_CONNECTION';
    else if (/snapshot/i.test(stderr)) error.code = 'B1_ARCHIVE_SNAPSHOT';
    else if (!safeCodes.has(error.code)) error.code = 'B1_ARCHIVE_CHILD';
    throw error;
  });
}

async function archiveRestore() {
  const staging = stagingUrl(false);
  const target = new URL(process.env.B1_LOCAL_RESTORE_DATABASE_URL);
  assert(target.protocol === 'postgresql:' && target.hostname === '127.0.0.1' &&
    target.pathname === '/arka_b1_restore_local' && !target.search && !target.hash);
  const archive = path.resolve(outputDir,'staging-synthetic.dump');
  const restoreList = path.resolve(outputDir,'restore-toc.list');
  const source = new Client(clientOptions(staging));
  const recovered = new Client(clientOptions(target));
  let capturedAt;
  try {
    await step('connect_archive_endpoints', async () => {
      await Promise.all([source.connect(),recovered.connect()]);
      await metadata(source,'neondb');
      await metadata(recovered,'arka_b1_restore_local');
      const [empty] = (await recovered.query("SELECT count(*)::int AS tables FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind IN ('r','p')")).rows;
      assert.equal(empty.tables,0);
    });
    await step('pg_dump_from_verified_synthetic_snapshot', async () => {
      await source.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
      try {
        const [{snapshot}] = (await source.query('SELECT pg_export_snapshot() AS snapshot')).rows;
        capturedAt=Date.now();
        const {rows:tables} = await source.query("SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind IN ('r','p')");
        const expected = new Map([['users',1],['arka_feature_migrations',6],['attendance_notification_rollouts',4]]);
        const queries = tables.map(({relname}) => {
          const literal = source.escapeLiteral(relname);
          return 'SELECT '+literal+' AS table_name,count(*)::int AS rows FROM public.'+source.escapeIdentifier(relname)+' HAVING count(*)>0';
        });
        const data = (await source.query(queries.join(' UNION ALL '))).rows;
        const unexpected = data.some(({table_name,rows})=>expected.get(table_name)!==rows);
        if (unexpected || data.length !== expected.size) throw Object.assign(new Error('Unexpected data'), {code:'ENODATA'});
        const [marker] = (await source.query("SELECT count(*)::int AS rows FROM public.users WHERE id=$1 AND email='b1-bootstrap@example.invalid' AND is_active=false",[fixture])).rows;
        assert.equal(marker.rows,1);
        await postgresTool('pg_dump',['--no-password','--format=custom','--schema=public','--no-owner','--no-acl','--snapshot='+snapshot,'--file='+archive],staging);
        return {snapshotUtc:new Date(capturedAt).toISOString(),bytes:fs.statSync(archive).size,sha256:sha(fs.readFileSync(archive))};
      } finally {
        await source.query('ROLLBACK');
      }
    });
    await step('pg_restore_list', async () => {
      const output = await postgresTool('pg_restore',['--list',archive],target);
      const lines = output.stdout.split('\n');
      const entries = lines.filter((line)=>/^\d+;/.test(line));
      const existingSchema = entries.filter((line)=>/^\d+; \d+ \d+ SCHEMA - public(?: |\r?$)/.test(line));
      assert.equal(existingSchema.length,1);
      write('restore-toc.list',lines.map((line)=>line===existingSchema[0] ? '; '+line : line).join('\n'));
      return {listRows:entries.length,existingPublicSchemaEntriesSkipped:1};
    });
    await step('pg_restore_local', async () => {
      const snapshotAgeAtStartMs=Date.now()-capturedAt;
      await postgresTool('pg_restore',['--no-password','--single-transaction','--exit-on-error','--no-owner','--no-acl','--use-list='+restoreList,'--dbname=arka_b1_restore_local',archive],target);
      return {snapshotAgeAtStartMs};
    });
    await step('verify_recovered_ledger_and_catalog', () => verifyRecovered(recovered, capturedAt));
  } finally {
    await Promise.allSettled([source.end(),recovered.end()]);
  }
}

function catalogueDiff(left, right, normalize = (entry) => entry) {
  const counts = new Map();
  for (const row of left.split('\n')) {
    const entry = normalize(row);
    counts.set(entry,(counts.get(entry)??0)+1);
  }
  for (const row of right.split('\n')) {
    const entry = normalize(row);
    counts.set(entry,(counts.get(entry)??0)-1);
  }
  return [...counts].filter(([,difference])=>difference!==0);
}

function normalizeArchiveArrayCast(entry) {
  return entry.replace(/\(ARRAY\[((?:'[a-z_]+'::character varying(?:, )?)+)\]\)::text\[\]/g, (_, items) =>
    'ARRAY[' + items.replace(/('[a-z_]+')::character varying/g, '($1::character varying)::text') + ']');
}

async function verifyRecovered(client, capturedAt) {
  const checks=await verifyExpand(client);
  const actual=await snapshot(client,'restored-expanded.jsonl');
  const expected=read('staging-expanded.jsonl');
  const restored=read('restored-expanded.jsonl');
  const raw=catalogueDiff(expected,restored);
  const semantic=catalogueDiff(expected,restored,normalizeArchiveArrayCast);
  write('archive-catalog-diff.json',JSON.stringify(raw,null,2));
  assert.equal(semantic.length,0);
  return {...checks,...actual,rawDiffEntries:raw.length,normalizedDiffEntries:semantic.length,
    ...(capturedAt ? {snapshotAgeAtVerificationMs:Date.now()-capturedAt} : {})};
}

async function metadata(client, database) {
  return transaction(client, 'BEGIN READ ONLY', async () => {
    const [row] = (await client.query("SELECT current_database() = $1 AS expected_database, current_setting('server_version_num')::int AS version_num, current_setting('transaction_read_only') AS access, current_user AS operator_role", [database])).rows;
    assert(row.expected_database && row.version_num >= 180000 && row.version_num < 190000 && row.access === 'on');
    return row;
  }, 'ROLLBACK');
}

async function verifyExpand(client) {
  return transaction(client, 'BEGIN READ ONLY', async () => {
    const ledger = (await client.query('SELECT migration_key AS key, checksum_sha256 AS hash FROM arka_feature_migrations ORDER BY migration_key')).rows;
    assert.deepEqual(ledger, migrations().map(({key, hash}) => ({key,hash})));
    const [counts] = (await client.query(`SELECT
      (SELECT count(*)::int FROM attendance_notification_rollouts WHERE mode='off') AS rollouts_off,
      (SELECT count(*)::int FROM attendance_notification_rollouts) AS rollout_rows,
      (SELECT count(*)::int FROM users WHERE id=$1 AND is_active=false) AS fixture_rows,
      (SELECT count(*)::int FROM pg_index i JOIN pg_class c ON c.oid=i.indrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND (NOT i.indisvalid OR NOT i.indisready)) AS invalid_indexes,
      (SELECT count(*)::int FROM pg_constraint c JOIN pg_namespace n ON n.oid=c.connamespace WHERE n.nspname='public' AND NOT c.convalidated) AS invalid_constraints`,[fixture])).rows;
    assert.deepEqual(counts,{rollouts_off:4,rollout_rows:4,fixture_rows:1,invalid_indexes:0,invalid_constraints:0});
    return {ledgerRows:ledger.length,...counts};
  }, 'ROLLBACK');
}

async function replay(client) {
  await step('bootstrap_verified_baseline', () => transaction(client, 'BEGIN', async () => {
    const before = Buffer.from(read('baseline.sql'), 'utf8');
    assert.equal(sha(before), baselineHash);
    const [empty] = (await client.query("SELECT count(*)::int AS tables FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind IN ('r','p')")).rows;
    assert.equal(empty.tables, 0);
    await client.query(before.toString('utf8'));
    await client.query("INSERT INTO users(id,nama_lengkap,email,is_active) VALUES($1,'B1 Synthetic Fixture','b1-bootstrap@example.invalid',false)",[fixture]);
    return {sha256:baselineHash};
  }));
  await step('catalog_replay_baseline', () => snapshot(client, 'replay-baseline.jsonl'));
  for (const migration of migrations()) {
    const apply = (finish = 'COMMIT') => transaction(client, 'BEGIN', async () => {
      await client.query(migration.sql);
      await client.query('INSERT INTO arka_feature_migrations(migration_key,checksum_sha256,applied_by) VALUES($1,$2,current_user)',[migration.key,migration.hash]);
      const [applied] = (await client.query('SELECT checksum_sha256 FROM arka_feature_migrations WHERE migration_key=$1',[migration.key])).rows;
      assert.equal(applied?.checksum_sha256,migration.hash);
      return {sha256:migration.hash};
    }, finish);
    if (migration.key.startsWith('0086_')) {
      const before = await step('0086_catalog_before_rollback', () => snapshot(client, '0086-before.jsonl'));
      await step('0086_apply_then_rollback', () => apply('ROLLBACK'));
      await step('0086_verify_rollback', async () => {
        const [state] = await transaction(client, 'BEGIN READ ONLY', async () => (await client.query(`
          SELECT to_regtype('public.attendance_correction_status') IS NULL AS enum_absent,
                 to_regclass('public.attendance_correction_requests') IS NULL AS table_absent,
                 NOT EXISTS (SELECT 1 FROM public.arka_feature_migrations WHERE migration_key=$1) AS ledger_absent
        `,[migration.key])).rows, 'ROLLBACK');
        assert.deepEqual(state,{enum_absent:true,table_absent:true,ledger_absent:true});
        assert.deepEqual(await snapshot(client, '0086-after-rollback.jsonl'),before);
        return state;
      });
      await step('0086_retry_commit', apply);
      continue;
    }
    await step(migration.key, apply);
  }
  await step('verify_replay', () => verifyExpand(client));
  await step('catalog_replay_expanded', () => snapshot(client, 'replay-expanded.jsonl'));
}

async function pooledSmoke() {
  const {Pool, neonConfig} = require('@neondatabase/serverless');
  neonConfig.webSocketConstructor = require('ws');
  const options = clientOptions(stagingUrl(true));
  const pool = new Pool({...options,max:2});
  pool.on('error', () => {});
  try {
    const client = await pool.connect();
    try {
      await step('neon_pooled_metadata', () => metadata(client, 'neondb'));
      await step('neon_pooled_schema_reads', async () => {
        const {drizzle} = require('drizzle-orm/neon-serverless');
        const {sql} = require('drizzle-orm');
        const db = drizzle(client);
        const result = await transaction(client, 'BEGIN READ ONLY', async () => {
          const reads = await db.execute(sql`SELECT
            EXISTS(SELECT id, user_id FROM absensi_karyawan LIMIT 1) AS has_attendance,
            EXISTS(SELECT id FROM notification_events LIMIT 1) AS has_events,
            EXISTS(SELECT id FROM attendance_correction_requests LIMIT 1) AS has_corrections,
            EXISTS(SELECT id FROM attendance_reminder_jobs LIMIT 1) AS has_reminders`);
          return reads.rows[0];
        }, 'ROLLBACK');
        return {schemaReads:4, ...result};
      });
    } finally {
      client.release();
    }
  } finally {
    await pool.end();
  }
}

async function main() {
  assert(outputDir);
  fs.mkdirSync(outputDir, {recursive:true,mode:0o700});
  if (mode === 'baseline') {
    await step('verify_export_main_schema', () => {
      assert.equal(sha(fs.readFileSync(path.join(outputDir,'baseline.sql'))), baselineHash);
      return {baselineRef,sha256:baselineHash};
    });
    return;
  }
  if (mode === 'compare') {
    await step('catalog_diff', () => {
      const left = read('replay-expanded.jsonl');
      const right = read('staging-expanded.jsonl');
      const diff = catalogueDiff(left,right);
      write('catalog-diff.json',JSON.stringify(diff,null,2));
      assert.equal(diff.length,0);
      return {entries:left.split('\n').length,sha256:sha(left),differences:0};
    });
    return;
  }
  if (mode === 'pooled') return pooledSmoke();
  if (mode === 'app-smoke' || mode === 'workflow') {
    await step('vitest_neon_pooled_fixture', async () => {
      assert.equal(process.env.B1_AUTHORIZE_STAGING_WRITE_SMOKE,'authorized');
      const fixtureFile = mode === 'workflow' ? 'workflow-fixture' : 'pooled-fixture';
      const output = await promisify(execFile)(process.execPath,[
        'node_modules/vitest/vitest.mjs','run',fixtureFile,'--config','scripts/b1/vitest.config.ts','--maxWorkers','1',
      ], {env:{
        ...process.env,
        DATABASE_URL:stagingUrl(true).toString(),
        B1_STAGING_WRITE_SMOKE:'authorized',
      }}).catch((error) => {
        const summary = stripVTControlCharacters(String(error.stdout || ''));
        const results = summary.match(/^\s*Tests\s+(\d+ failed|\d+ passed).*$/m)?.[1];
        if (results) console.log('Vitest fixture result: '+results);
        for (const line of summary.split('\n').filter((line) => /^\s*× /.test(line))) console.log(line);
        throw error;
      });
      return {testsPassed:Number(stripVTControlCharacters(output.stdout).match(/^\s*Tests\s+(\d+) passed/m)?.[1]) || 0};
    });
    return;
  }
  if (mode === 'archive-restore') return archiveRestore();
  assert(['replay','staging'].includes(mode));
  const local = mode === 'replay';
  const client = new Client(clientOptions(local ? guardLocal() : stagingUrl(false)));
  try {
    await step('connect', async () => { await client.connect(); });
    await step('postgres_metadata', () => metadata(client,local ? 'arka_b1_replay' : 'neondb'));
    if (local) await replay(client);
    else {
      await step('verify_staging', () => verifyExpand(client));
      await step('catalog_staging_expanded', () => snapshot(client,'staging-expanded.jsonl'));
    }
  } finally {
    await client.end();
  }
}

main().catch(() => {
  console.error('B1 runner stopped. See step status. Connection strings and raw database errors are suppressed.');
  process.exitCode=1;
});
