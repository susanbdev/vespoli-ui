import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import type { FontManifestDoc } from "../packages/styled-compiler/src/manifests.ts";

const requireFont = createRequire(import.meta.url);
const glyphLicense = "LicenseRef-susanbdev-Personal-Non-Commercial-1.0";
const noticeFile = "fonts/COPYRIGHT.txt";
const proseFonts = [
  ["instrument-sans", "Instrument Sans"],
  ["fraunces", "Fraunces"]
] as const;

function openArchive(archive: string) {
  const files = execFileSync("tar", ["-tzf", archive], { encoding: "utf8" }).split("\n");
  return (file: string): Buffer => {
    const member = `package/${file}`;
    assert.equal(files.filter((name) => name === member).length, 1, `${archive} must contain exactly one ${member}`);
    return execFileSync("tar", ["-xOzf", archive, "--", member]);
  };
}

export function verifyArchiveLicenses(root: string, uiArchive: string, lifecycleArchive: string): void {
  const canonicalLicense = fs.readFileSync(path.join(root, "LICENSE"));
  const ui = openArchive(uiArchive);
  const lifecycle = openArchive(lifecycleArchive);
  for (const [name, read] of [["vespoli-ui", ui], ["@vespoli/lifecycle", lifecycle]] as const) {
    const metadata = JSON.parse(read("package.json").toString("utf8"));
    assert.equal(metadata.name, name);
    assert.equal(metadata.license, "SEE LICENSE IN LICENSE", `${name} must declare its bundled LICENSE`);
    assert.ok(read("LICENSE").equals(canonicalLicense), `${name} LICENSE differs from the repository LICENSE`);
  }

  const { fonts } = JSON.parse(ui("dist/font-manifest.json").toString("utf8")) as FontManifestDoc;
  assert.deepEqual(fonts.map(({ id, license, licenseNoticeFile }) => [id, license, licenseNoticeFile]), [
    ["vui-glyphs", glyphLicense, noticeFile],
    ["instrument-sans-latin", "OFL-1.1", noticeFile],
    ["fraunces-latin", "OFL-1.1", noticeFile]
  ], "Packaged font license metadata differs from the approved grants");

  const notices = [
    "VUI Self-Hosted Font Redistribution Notices",
    "",
    "vui-glyphs.woff2",
    `License: ${glyphLicense}`,
    canonicalLicense.toString("utf8").trimEnd()
  ];
  for (const [name, family] of proseFonts) {
    const source = `@fontsource-variable/${name}`;
    const licensePath = path.join(path.dirname(requireFont.resolve(`${source}/package.json`)), "LICENSE");
    const ofl = fs.readFileSync(licensePath, "utf8").trimEnd();
    notices.push("", family, ofl);
  }
  const expectedNotice = Buffer.from(notices.join("\n") + "\n");
  assert.ok(ui(`dist/${noticeFile}`).equals(expectedNotice), "Packaged font notice differs from the repository and Fontsource licenses");
}

export function verifyPackagedLicenses(root: string): void {
  const scratch = fs.mkdtempSync(path.join(root, "dist", "archive-license-"));
  try {
    function pack(name: string): string {
      const [result] = JSON.parse(execFileSync("npm", [
        "pack", "--prefix", scratch, "--offline", "--ignore-scripts", "--json",
        "--cache", path.join(scratch, "npm-cache"),
        "--userconfig", path.join(scratch, "user.npmrc"), "--globalconfig", path.join(scratch, "global.npmrc"),
        "--logs-max=0", "--update-notifier=false", "--pack-destination", scratch,
        "--", path.join(root, "packages", name)
      ], {
        cwd: scratch,
        encoding: "utf8",
        env: {
          PATH: [path.dirname(process.execPath), process.env.PATH].filter(Boolean).join(path.delimiter),
          HOME: process.env.HOME
        }
      })) as [{ filename: string }];
      return path.join(scratch, result.filename);
    }
    verifyArchiveLicenses(root, pack("ui"), pack("lifecycle"));
    console.log("[check-package] PASS | both archives carry the canonical LICENSE and approved font notices");
  } finally {
    fs.rmSync(scratch, { recursive: true, force: true });
  }
}
