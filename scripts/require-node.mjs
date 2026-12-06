const version = process.version.slice(1);
const stableVersion = /^(\d+)\.\d+\.\d+(?:\+[0-9A-Za-z.-]+)?$/.exec(version);

if (!stableVersion || Number(stableVersion[1]) < 24) {
  console.error(`VUI development and builds require Node.js >=24.0.0 (found ${version}).`);
  process.exit(1);
}
