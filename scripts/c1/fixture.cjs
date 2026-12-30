const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const { randomBytes, createHash } = require("node:crypto");
const fs = require("node:fs");
const net = require("node:net");
const path = require("node:path");
const { Client } = require("pg");

const root = path.resolve(__dirname, "../..");
const baseline = "91ab62130f20a53ecc6edb4922f3a55eed03e89b";
const baselineHash = "c684699456a3ae9aa21fc0c49980e6f7fdac001398634fc3a2e7d6e0d27e2791";

async function reservePort() {
  const server = net.createServer();
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const { port } = server.address();
  await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  return port;
}

function removeStoppedFixture(scratch, data, env) {
  try {
    fs.rmSync(scratch, { recursive: true, force: true, maxRetries: 4, retryDelay: 250 });
  } catch (error) {
    if (process.platform !== "win32" || error.code !== "EPERM") throw error;
    assert.ok(!fs.existsSync(path.join(data, "postmaster.pid")));
    const powershell = path.join(env.SystemRoot, "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
    execFileSync(powershell, [
      "-NoProfile", "-NonInteractive", "-Command",
      "if (Test-Path -LiteralPath $env:C1_FIXTURE_CLEANUP) { Remove-Item -LiteralPath $env:C1_FIXTURE_CLEANUP -Recurse -Force -ErrorAction Stop }",
    ], {
      cwd: path.dirname(scratch),
      env: { ...env, C1_FIXTURE_CLEANUP: scratch },
      stdio: "inherit",
      timeout: 30000,
    });
  }
}

async function withFixture(run) {
  assert.ok(require("semver").satisfies(process.version, require("../../package.json").engines.node));
  assert.ok(path.isAbsolute(process.env.C1_PG_BIN ?? ""), "Set C1_PG_BIN to the PostgreSQL 18 bin directory");
  const env = Object.fromEntries(
    ["PATH", "SystemRoot", "WINDIR", "COMSPEC", "TEMP", "TMP"].map(key => [key, process.env[key] ?? ""]),
  );
  env.LC_ALL = "C";
  const workRoot = fs.realpathSync(root);
  const scratch = fs.mkdtempSync(path.join(workRoot, ".c1-local-"));
  const data = path.join(scratch, "data");
  const password = randomBytes(24).toString("hex");
  const passwordFile = path.join(scratch, "password");
  const pg = (tool, args) => execFileSync(
    path.join(process.env.C1_PG_BIN, tool + (process.platform === "win32" ? ".exe" : "")),
    args, { cwd: scratch, env, encoding: "utf8", timeout: 60000, stdio: ["ignore", "inherit", "inherit"] },
  );
  let startAttempted = false;
  let client;
  try {
    const port = await reservePort();
    fs.writeFileSync(passwordFile, password + "\n", { mode: 0o600 });
    pg("initdb", ["-D", data, "-U", "c1_fixture", "--locale=C", "--encoding=UTF8", "--no-sync",
      "--auth=scram-sha-256", "--pwfile=" + passwordFile]);
    fs.unlinkSync(passwordFile);
    startAttempted = true;
    fs.appendFileSync(path.join(data, "postgresql.conf"),
      `\nlisten_addresses = '127.0.0.1'\nport = ${port}\nunix_socket_directories = ''\n`);
    const log = path.join(scratch, "postgres.log");
    try {
      pg("pg_ctl", ["-D", data, "-l", log, "-w", "-t", "20", "start"]);
    } catch (error) {
      if (fs.existsSync(log)) console.error(fs.readFileSync(log, "utf8"));
      throw error;
    }

    const config = { host: "127.0.0.1", port, user: "c1_fixture", password, database: "postgres",
      ssl: false, connectionTimeoutMillis: 5000, statement_timeout: 15000, lock_timeout: 3000 };
    client = new Client(config);
    await client.connect();
    await client.query("CREATE DATABASE arka_c1_fixture");
    await client.end();
    config.database = "arka_c1_fixture";
    client = new Client(config);
    await client.connect();
    const { rows: [identity] } = await client.query(
      "SELECT host(inet_server_addr()) AS host, inet_server_port() AS port, current_database() AS db",
    );
    assert.deepEqual(identity, { host: config.host, port, db: config.database });

    const schema = path.join(scratch, "baseline.ts");
    fs.writeFileSync(schema, execFileSync("git", ["show", `${baseline}:src/server/db/schema.ts`],
      { cwd: root, env }));
    const ddl = execFileSync(process.execPath, [
      path.join(root, "node_modules/drizzle-kit/bin.cjs"), "export", "--dialect=postgresql", "--schema=./baseline.ts",
    ], { cwd: scratch, env, encoding: "utf8", maxBuffer: 4 * 1024 * 1024 }).replace(/\r\n/g, "\n");
    assert.equal(createHash("sha256").update(ddl).digest("hex"), baselineHash);
    await client.query(ddl);

    const migrationDir = path.join(root, "drizzle/migrations");
    const migrations = fs.readdirSync(migrationDir).filter(name => /^00(8[3-9]|9[0-3])_.*\.sql$/.test(name)).sort();
    assert.deepEqual(migrations.map(name => name.slice(0, 4)),
      ["0083", "0084", "0085", "0086", "0087", "0088", "0089", "0090", "0091", "0092", "0093"]);
    for (const name of migrations) {
      await client.query("BEGIN");
      await client.query(fs.readFileSync(path.join(migrationDir, name), "utf8"));
      await client.query("COMMIT");
    }
    // EM-03: explicit additional fixture schema only; no external target.
    for (const name of ["0100_employee_account_kind.sql", "0101_employee_kind_employment_default.sql"]) {
      await client.query("BEGIN");
      await client.query(fs.readFileSync(path.join(migrationDir, name), "utf8"));
      await client.query("COMMIT");
    }
    const seed = fs.readFileSync(path.join(__dirname, "seed.sql"), "utf8");
    await client.query(seed);
    await client.query(seed);
    await run(client, Object.freeze(config));
  } finally {
    try {
      await client?.end();
    } finally {
      if (startAttempted && fs.existsSync(path.join(data, "postmaster.pid"))) {
        pg("pg_ctl", ["-D", data, "-m", "fast", "-w", "-t", "20", "stop"]);
      }
      const resolvedScratch = fs.realpathSync(scratch);
      assert.equal(path.dirname(resolvedScratch), workRoot);
      assert.ok(path.basename(resolvedScratch).startsWith(".c1-local-"));
      removeStoppedFixture(resolvedScratch, data, env);
    }
  }
}

async function smoke(client, config) {
  const { rows: [counts] } = await client.query(`
    SELECT (SELECT count(*)::int FROM users) AS users,
           (SELECT count(*)::int FROM attendance_group_memberships) AS memberships,
           (SELECT count(*)::int FROM attendance_schedule_overrides) AS overrides,
           (SELECT count(*)::int FROM users CROSS JOIN generate_series(0, 59)) AS days
  `);
  assert.deepEqual(counts, { users: 13, memberships: 13, overrides: 2, days: 780 });
  const override = "INSERT INTO attendance_schedule_overrides (user_id, work_date, kind, shift_version_id) VALUES ";
  await assert.rejects(client.query(override + "('c1-user-1', '2030-01-06', 'work', NULL)"), { code: "23514" });
  await assert.rejects(client.query(override + "('c1-user-1', '2030-01-04', 'off', NULL)"), { code: "23505" });
  await assert.rejects(client.query(`
    INSERT INTO attendance_day_snapshots (id, user_id, work_date, state, snapshot, checkout_expected_at)
    VALUES ('c1-invalid', 'c1-user-1', '2030-01-01', 'scheduled', '{}', now())
  `), { code: "23514" });

  const peer = new Client(config);
  await peer.connect();
  try {
    const key = "hashtext('arka-attendance-day'), hashtext('c1-user-1:2030-01-04')";
    await client.query("BEGIN");
    await client.query(`SELECT pg_advisory_xact_lock(${key})`);
    const acquired = async () => (await peer.query(`SELECT pg_try_advisory_xact_lock(${key}) AS ok`)).rows[0].ok;
    assert.equal(await acquired(), false);
    await client.query("COMMIT");
    assert.equal(await acquired(), true);
  } finally {
    await peer.end();
  }
  console.log("C1 fixture PASS: 13 users, 780 user-days, constraints and two-session advisory lock");
}

module.exports = { withFixture };
if (require.main === module) {
  withFixture(smoke).catch(error => {
    console.error(error);
    process.exitCode = 1;
  });
}
