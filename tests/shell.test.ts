import { existsSync, readFileSync, realpathSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import contribute from "../index.client";

const VERSION = /^(\d+)\.(\d+)\.(\d+)(?:-([a-z]+)\.(\d+))?$/;
// Orders two versions of the form 1.2.3 or 1.2.3-preview.4; a release sorts after its previews.
function compareVersions(a: string, b: string): number {
  const [x, y] = [a, b].map((value) => {
    const match = VERSION.exec(value);
    if (!match) throw new Error(`Not a valid version: ${value}`);
    return match;
  });
  for (let i = 1; i <= 3; i += 1) {
    if (Number(x![i]) !== Number(y![i])) return Number(x![i]) - Number(y![i]);
  }
  if (!x![4] && !y![4]) return 0;
  if (!x![4]) return 1;
  if (!y![4]) return -1;
  return x![4] === y![4] ? Number(x![5]) - Number(y![5]) : x![4] < y![4] ? -1 : 1;
}

const ID = "vscodium-ide";
const NAME = "VSCodium";
const LICENSE_ID = "MIT";
const LICENSE_HEAD = /^MIT License/;
const root = path.resolve(import.meta.dirname, "..");
// node_modules is a link to the host app workspace, whose parent holds packages/.
const hostApp = path.dirname(realpathSync(path.join(root, "node_modules")));
const read = (name: string) => readFileSync(path.join(root, name), "utf8");
const json = (name: string) => JSON.parse(read(name));
const manifest = json("amble-plugin.json");
const pkg = json("package.json");

describe("manifest", () => {
  it("identifies the add-on", () => {
    expect(manifest.id).toBe(ID);
    expect(manifest.id).toMatch(/^[a-z0-9][a-z0-9-]*$/);
    expect(manifest.name).toBe(NAME);
    expect(manifest.category).toBe("plugin");
    expect(manifest.description.length).toBeGreaterThan(20);
  });
  it("states the host range it supports", () => {
    expect(manifest.requirements.paseo).toMatch(/^>=\d+\.\d+\.\d+ <\d+\.\d+\.\d+$/);
    expect(manifest.requirements.lyre).toMatch(
      /^>=\d+\.\d+\.\d+ <\d+\.\d+\.\d+ \|\| \d+\.\d+\.\d+-test$/,
    );
  });
  it("declares no capabilities, permissions, tools, server entry or credentials", () => {
    const allowed = ["id", "name", "category", "description", "icon", "requirements"];
    expect(Object.keys(manifest).filter((key) => !allowed.includes(key))).toEqual([]);
    expect(Object.keys(manifest.requirements).sort()).toEqual(["lyre", "paseo"]);
    expect(JSON.stringify(manifest.requirements)).not.toMatch(
      /permission|credential|token|secret|network|filesystem|tool/i,
    );
  });
  it("points at an icon that is a real PNG", () => {
    const icon = path.join(root, manifest.icon);
    expect(existsSync(icon)).toBe(true);
    const bytes = readFileSync(icon);
    expect([...bytes.subarray(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const width = bytes.readUInt32BE(16);
    const height = bytes.readUInt32BE(20);
    expect(width).toBe(height);
    expect(width).toBeGreaterThanOrEqual(64);
    expect(statSync(icon).size).toBeLessThan(512 * 1024);
  });
});

describe("package", () => {
  it("is private, ESM and named for the add-on", () => {
    expect(pkg.name).toMatch(/^@amble\//);
    expect(pkg.private).toBe(true);
    expect(pkg.type).toBe("module");
    expect(pkg.version).toMatch(/^\d+\.\d+\.\d+(-[a-z]+\.\d+)?$/);
  });
  it("ships the manifest, the client entry, assets and the licence, and every listed file exists", () => {
    for (const entry of ["amble-plugin.json", "index.client.ts", "assets", "README.md", "LICENSE"])
      expect(pkg.files).toContain(entry);
    for (const entry of pkg.files as string[])
      expect(existsSync(path.join(root, entry)), entry).toBe(true);
  });
  it("has no server entry and no runtime dependencies", () => {
    expect(existsSync(path.join(root, "index.server.ts"))).toBe(false);
    expect(pkg.files.some((file: string) => /server/.test(file))).toBe(false);
    expect(pkg.dependencies).toBeUndefined();
    expect(
      pkg.scripts?.postinstall ?? pkg.scripts?.install ?? pkg.scripts?.preinstall,
    ).toBeUndefined();
  });
  it("declares the plugin SDK as a peer, pinned to one minor series", () => {
    expect(pkg.peerDependencies["@amble/plugin"]).toMatch(/^>=\d+\.\d+\.\d+ <\d+\.\d+\.\d+$/);
    expect(Object.keys(pkg.peerDependencies)).toEqual(["@amble/plugin"]);
  });
  it("declares a test script", () => {
    expect(pkg.scripts?.test).toMatch(/vitest/);
  });
  it("licence in package.json matches the licence file", () => {
    expect(pkg.license).toBe(LICENSE_ID);
    expect(read("LICENSE")).toMatch(LICENSE_HEAD);
  });
  it("keeps the third-party icon licence beside the assets", () => {
    expect(existsSync(path.join(root, "assets/ICONS-LICENSE.txt"))).toBe(true);
    expect(read("assets/ICONS-LICENSE.txt")).toMatch(/licen[sc]e/i);
  });
  it("has no secrets or machine paths in tracked text files", () => {
    const files = ["package.json", "amble-plugin.json", "index.client.ts", "README.md"];
    for (const file of files) {
      const text = read(file);
      expect(text, file).not.toMatch(
        /(ghp_|github_pat_|sk-[A-Za-z0-9]{20}|AKIA[0-9A-Z]{16}|-----BEGIN [A-Z ]*PRIVATE KEY)/,
      );
      expect(text, file).not.toMatch(/[A-Za-z]:\\Users\\|\/home\/[a-z]+\//);
    }
  });
});

describe("client entry", () => {
  it("imports only types, so loading it runs no host code", () => {
    const source = read("index.client.ts");
    const imports = source.split("\n").filter((line) => /^\s*import\b/.test(line));
    expect(imports.length).toBeGreaterThan(0);
    for (const line of imports) expect(line).toMatch(/^import type\b/);
    expect(source).not.toMatch(
      /\b(require|fetch|eval)\s*\(|XMLHttpRequest|process\.env|child_process/,
    );
  });
  it("contributes nothing: touching the client context at all would throw", () => {
    const client = new Proxy(
      {},
      {
        get: (_target, property) => {
          throw new Error(`The activation marker touched client.${String(property)}`);
        },
      },
    );
    expect(() => contribute(client as never)).not.toThrow();
  });
  it("returns a cleanup that can be called repeatedly and returns nothing", () => {
    const cleanup = contribute({} as never);
    expect(typeof cleanup).toBe("function");
    expect(cleanup()).toBeUndefined();
    expect(cleanup()).toBeUndefined();
  });
  it("is the only source file, so there is no hidden behaviour to ship", () => {
    const sources = readdirSync(root).filter(
      (name) => /\.(ts|tsx|js|mjs|cjs)$/.test(name) && !name.startsWith("vitest.config"),
    );
    expect(sources).toEqual(["index.client.ts"]);
  });
});

describe("host catalog agrees with this repository", () => {
  const catalogFile = path.join(
    hostApp,
    "packages/server/src/features/plugin-inventory/curated-plugins/built-addons.json",
  );
  const entry = (JSON.parse(readFileSync(catalogFile, "utf8")) as Record<string, any>[]).find(
    (item) => item.id === ID,
  );
  it("lists the add-on", () => {
    expect(entry).toBeDefined();
  });
  it("offers a version no newer than this package, with its licence and tag", () => {
    // A repository releases before the host catalog adopts the new version.
    expect(entry!.version).toMatch(VERSION);
    expect(compareVersions(entry!.version, pkg.version)).toBeLessThanOrEqual(0);
    expect(entry!.license).toBe(pkg.license);
    expect(entry!.releaseTag).toBe(`${ID}-v${entry!.version}`);
    expect(entry!.category).toBe(manifest.category);
    expect(entry!.name).toBe(manifest.name);
  });
});
