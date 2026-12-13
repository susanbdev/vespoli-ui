#!/bin/sh
set -eu

package_dir=$(CDPATH= cd -- "$(dirname "$0")/.." && pwd)
archive=$(realpath "${1:?Pass the npm archive to test}")
test -f "$archive"
mkdir -p "$package_dir/dist"
scratch=$(mktemp -d "$package_dir/dist/package-smoke.XXXXXX")
trap 'rm -rf "$scratch"' EXIT

react19=$(node -p 'require(process.argv[1]).devDependencies.react' "$package_dir/../../package.json")
for version in 18.0.0 "$react19"; do
  mkdir "$scratch/$version"
  (
    cd "$scratch/$version"
    printf '%s\n' '{"private":true,"type":"module"}' > package.json
    npm install --workspaces=false --ignore-scripts --no-save --no-package-lock --no-audit --no-fund \
      "$archive" "react@$version" "react-dom@$version"
    node --input-type=module - "$version" <<'JS'
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const version = process.argv[2];
for (const dependency of ["react", "react-dom"]) {
  assert.equal(require.resolve(`${dependency}/package.json`), `${process.cwd()}/node_modules/${dependency}/package.json`);
  assert.equal(require(`${dependency}/package.json`).version, version);
}
assert.equal(fileURLToPath(import.meta.resolve("@susanbdev/state")), `${process.cwd()}/node_modules/@susanbdev/state/dist/index.js`);
assert.equal(fileURLToPath(import.meta.resolve("@susanbdev/state/records")), `${process.cwd()}/node_modules/@susanbdev/state/dist/records.js`);
JS
    cp "$package_dir/test/"*.ts .
    tsc --noEmit --target ES2022 --module NodeNext --strict --skipLibCheck types.ts records-types.ts
    echo "Testing npm archive with React $version"
    node --test ./*.test.ts ./*.e2e.ts
  )
done
