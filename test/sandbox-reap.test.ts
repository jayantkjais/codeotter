// Startup removes sandbox containers and trees a crashed run left behind.
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { existsSync, mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { test } from "node:test";
import type { ChildProcess } from "node:child_process";

test("leftover sandbox containers and trees are reaped", async (ctx) => {
  const home = mkdtempSync(join(tmpdir(), "codeotter-reap-"));
  const root = join(home, "sandbox");
  mkdirSync(root);
  Object.assign(process.env, { CODEOTTER_HOME: home, CODEOTTER_SANDBOX_DIR: root, PR_SCORER_DATA: join(home, "data"), PB_URL: "", CODEOTTER_UPDATE_CHECK: "0" });
  for (const k of ["CODEOTTER_CONTAINER", "CODEOTTER_SANDBOX_VOLUME"]) delete process.env[k];
  const S = await import("../core/sandbox.ts");
  ctx.after(() => { S.setSandboxSpawn(null); rmSync(home, { recursive: true, force: true }); });

  const calls: string[][] = [];
  let ps = "";
  let dockerMissing = false;
  S.setSandboxSpawn((cmd: string, args: string[]): ChildProcess => {
    calls.push([cmd, ...args]);
    if (dockerMissing) throw Object.assign(new Error("spawn docker ENOENT"), { code: "ENOENT" });
    const p = new EventEmitter() as ChildProcess & EventEmitter;
    const stdout = new PassThrough(), stderr = new PassThrough();
    Object.assign(p, { stdout, stderr, kill: () => true });
    setImmediate(() => { if (args[0] === "ps") stdout.write(ps); stdout.end(); stderr.end(); setImmediate(() => p.emit("close", 0)); });
    return p;
  });
  const tree = (name: string, hoursOld = 0) => {
    const path = join(root, name);
    mkdirSync(join(path, "work"), { recursive: true });
    const t = new Date(Date.now() - hoursOld * 3600e3);
    utimesSync(path, t, t);
    return path;
  };

  const legacyStale = tree("codeotter-sandbox-Ab12Cd", 2);
  const legacyFresh = tree("codeotter-sandbox-Ef34Gh");
  const unrelated = tree("something-else", 5);
  assert.deepEqual(await S.reapSandboxes(), { containers: 0, trees: 1 });
  assert.deepEqual([existsSync(legacyStale), existsSync(legacyFresh), existsSync(unrelated)], [false, true, true]);
  assert.equal(calls.length, 0, "no sandbox has run here: docker is not asked");
  ctx.diagnostic("before any run: only trees older than the longest run go, docker untouched");

  const self = "0123456789abcdef", other = "fedcba9876543210";
  mkdirSync(join(home, "data"));
  writeFileSync(join(home, "data", "sandbox-instance"), `${self}\n`);
  const ownFresh = tree(`codeotter-sandbox-${self}-Aa11Bb`);
  const otherFresh = tree(`codeotter-sandbox-${other}-Cc22Dd`);
  const otherStale = tree(`codeotter-sandbox-${other}-Ee33Ff`, 1);
  ps = `${"a".repeat(64)} codeotter-sbx-111111111111\n${"b".repeat(64)} codeotter-sbx-222222222222\nWARNING: not an id\n`;
  assert.deepEqual(await S.reapSandboxes(), { containers: 2, trees: 2 });
  assert.deepEqual([existsSync(ownFresh), existsSync(otherFresh), existsSync(otherStale), existsSync(legacyFresh)], [false, true, false, true]);
  const [list, remove] = calls;
  assert.deepEqual(list.slice(0, 2), ["docker", "ps"]);
  assert.ok(list.includes("label=codeotter.sandbox=1") && list.includes(`label=codeotter.instance=${self}`), "only this instance's containers are listed");
  assert.deepEqual(remove, ["docker", "rm", "-f", "a".repeat(64), "b".repeat(64)]);
  assert.equal(calls.length, 2);
  ctx.diagnostic("after a crash: this instance's containers and trees go; another instance's live tree stays");

  calls.length = 0;
  ps = "";
  assert.deepEqual(await S.reapSandboxes(), { containers: 0, trees: 0 });
  assert.equal(calls.length, 1, "nothing listed: nothing removed");
  dockerMissing = true;
  assert.deepEqual(await S.reapSandboxes(), { containers: 0, trees: 0 }, "no docker CLI: no error");
  ctx.diagnostic("nothing left or no docker: a no-op");

  const argv = S.dockerRunArgs({ name: "n", instance: self, image: "i", dir: "/d", script: "x", args: [], network: false, user: "1:1" });
  assert.equal(argv[argv.indexOf(`codeotter.instance=${self}`) - 1], "--label");
  ctx.diagnostic("every sandbox container carries its instance label");
});
