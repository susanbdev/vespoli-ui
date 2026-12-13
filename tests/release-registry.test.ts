import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { registration, verifyAttestation, verifyCertificate, verifyRegistry } from "../scripts/release/registry.mjs";

const name = "@susanbdev/state";
const version = "0.1.0";
const repository = "susanbdev/vespoli-ui";
const commit = "ab7f7a58e72221733b4236a9a1a1b9b9990676d2";
const archive = Buffer.from("archive bytes");
const digest = createHash("sha512").update(archive).digest();
const integrity = `sha512-${digest.toString("base64")}`;
const hexDigest = digest.toString("hex");
const origin = "https://registry.npmjs.org";
const versionUrl = `${origin}/@susanbdev%2fstate/${version}`;
const tarball = `${origin}/${name}/-/state-${version}.tgz`;
const attestationsUrl = `${origin}/-/npm/v1/attestations/@susanbdev%2fstate@${version}`;
const predicateType = "https://slsa.dev/provenance/v1";
const request = { mode: "preflight", archive, version, repository, commit };

// Raw application/json bodies observed in anonymous GETs to registry.npmjs.org.
const missingPackage = '"Not Found"'; // Exact version of an unknown package
const missingVersion = '"version not found: 999999.0.0"'; // /@types%2fnode/999999.0.0
const missingPackument = '{"error":"Not found"}'; // Unversioned package endpoint

function versionNotFound(body: string, mediaType = "application/json") {
  return new Response(body, { status: 404, headers: { "content-type": mediaType } });
}

function manifest({ provenance = true, sri = integrity, url = tarball, releaseVersion = version } = {}) {
  return Response.json({
    name, version: releaseVersion,
    dist: {
      integrity: sri, tarball: url,
      ...(provenance && { attestations: { url: attestationsUrl, provenance: { predicateType } } }),
    },
  });
}

function serve(...responses: Array<[string, Response | Error]>) {
  let next = 0;
  return async (url: string, options: RequestInit) => {
    assert.equal(options.redirect, "error");
    assert.equal(options.cache, "no-store");
    const [path, response] = responses[next++]!;
    assert.equal(url, path);
    const headers = new Headers(options.headers);
    assert.equal(headers.get("authorization"), null);
    if (!path.endsWith(".tgz") && !path.includes("/-/npm/v1/attestations/")) {
      assert.equal(headers.get("accept"), "application/json");
    }
    if (response instanceof Error) throw response;
    return response;
  };
}

test("only an unlisted name can enter first registration", async () => {
  const url = origin + "/@susanbdev%2fstate";
  assert.equal(await registration(name, serve([url, versionNotFound(missingPackument)])), "unregistered");
  assert.equal(await registration(name, serve([url, Response.json({ name, versions: {} })])), "registered");
  await assert.rejects(registration(name, serve([url, versionNotFound(missingPackage)])));
  await assert.rejects(registration(name, serve([url, new Response(null, { status: 403 })])));
});

test("accepts the observed npm exact-version 404 responses", async () => {
  assert.equal(await verifyRegistry(request, {
    fetchRegistry: serve([versionUrl, versionNotFound(missingPackage)]),
  }), "absent");
  assert.equal(await verifyRegistry({ ...request, packageName: "@types/node", version: "999999.0.0" }, {
    fetchRegistry: serve([`${origin}/@types%2fnode/999999.0.0`, versionNotFound(missingVersion, "application/json; charset=utf-8")]),
  }), "absent");
});

test("rejects unexpected and malformed responses at the exact-version endpoint", async () => {
  for (const body of [missingPackument, '{"error":"Not found","statusCode":404}', '"gateway 404"', missingVersion]) {
    await assert.rejects(verifyRegistry(request, {
      fetchRegistry: serve([versionUrl, versionNotFound(body)]),
    }), /Unexpected npm version lookup 404 response/);
  }
  await assert.rejects(verifyRegistry(request, {
    fetchRegistry: serve([versionUrl, versionNotFound(missingPackage, "text/html")]),
  }), /Unexpected npm version lookup 404 media type/);
  await assert.rejects(verifyRegistry(request, {
    fetchRegistry: serve([versionUrl, new Response(null, { status: 404 })]),
  }), /Unexpected npm version lookup 404 media type/);
  await assert.rejects(verifyRegistry(request, {
    fetchRegistry: serve([versionUrl, versionNotFound("Not Found")]),
  }), SyntaxError);
});

test("access failures and transient registry errors fail closed", async () => {
  for (const status of [401, 403, 429, 503]) {
    await assert.rejects(verifyRegistry(request, {
      fetchRegistry: serve([versionUrl, new Response(missingPackage, { status, headers: { "content-type": "application/json" } })]),
    }), new RegExp(`HTTP ${status}`));
  }
  await assert.rejects(verifyRegistry(request, {
    fetchRegistry: serve([versionUrl, new Error("TLS failure")]),
  }), /Could not reach npm registry/);
});

test("a conflicting version, URL, or downloaded archive is rejected", async () => {
  await assert.rejects(verifyRegistry(request, {
    fetchRegistry: serve([versionUrl, manifest({ releaseVersion: "0.1.1" })]),
  }), /npm returned a different package or version/);
  for (const response of [manifest({ sri: "sha512-conflict" }), manifest({ url: "https://example.org/archive" })]) {
    await assert.rejects(verifyRegistry(request, {
      fetchRegistry: serve([versionUrl, response]),
    }), /refers to a different archive/);
  }
  await assert.rejects(verifyRegistry(request, {
    fetchRegistry: serve([versionUrl, manifest()], [tarball, new Response("different bytes")]),
  }), /Downloaded npm archive differs/);
});

test("requires next and rejects latest for an authenticated prerelease", async () => {
  const rc = "0.1.1-rc.1";
  const url = tarball.replace(version, rc);
  const proof = attestationsUrl.replace(version, rc);
  function check(tags: Record<string, string>) {
    return verifyRegistry({ ...request, version: rc, mode: "verify" }, {
      fetchRegistry: serve(
        [versionUrl.replace(version, rc), Response.json({ name, version: rc, dist: {
          integrity, tarball: url, attestations: { url: proof, provenance: { predicateType } }
        } })],
        [url, new Response(archive)], [proof, Response.json({ attestations: [{ predicateType }] })],
        [origin + "/@susanbdev%2fstate", Response.json({ name, "dist-tags": tags })]
      ), delays: [], authenticate: async () => {}
    });
  }
  assert.equal(await check({ next: rc }), "verified");
  await assert.rejects(check({ next: rc, latest: rc }), /never be latest/);
  await assert.rejects(check({ next: version }), /prerelease dist-tag/);
});

test("a published version with delayed provenance never becomes publishable", async () => {
  const fetchRegistry = serve(
    [versionUrl, manifest({ provenance: false })], [tarball, new Response(archive)],
    [versionUrl, versionNotFound(missingPackage)],
  );
  await assert.rejects(verifyRegistry(request, { fetchRegistry, delays: [1], sleep: async () => {} }), /npm provenance did not become available/);
});

test("post-publish verification retries bounded visibility and requires signature authentication", async () => {
  const fetchRegistry = serve(
    [versionUrl, versionNotFound(missingPackage)],
    [versionUrl, manifest()], [tarball, new Response(archive)], [attestationsUrl, new Response(null, { status: 404 })],
    [versionUrl, manifest()], [tarball, new Response(archive)], [attestationsUrl, Response.json({ attestations: [{ predicateType }] })],
  );
  const elapsed: number[] = [];
  let audited = 0;
  assert.equal(await verifyRegistry({ ...request, mode: "verify" }, {
    fetchRegistry,
    delays: [3, 9],
    sleep: async (delay: number) => { elapsed.push(delay); },
    authenticate: async (release: object) => {
      assert.deepEqual(release, { packageName: name, packageDirectory: "state", version, integrity, tarball, hexDigest, repository, commit });
      audited++;
    },
  }), "verified");
  assert.equal(audited, 1);
  assert.deepEqual(elapsed, [3, 9]);
  await assert.rejects(verifyRegistry(request, {
    fetchRegistry: serve([versionUrl, manifest()], [tarball, new Response(archive)],
      [attestationsUrl, Response.json({ attestations: [{ predicateType }] })]),
    authenticate: async () => { throw new Error("Sigstore verification failed"); },
  }), /Sigstore verification failed/);
});

test("uses the configured package name and directory for another release", async () => {
  const packageName = "@susanbdev/styled-compiler";
  const packageDirectory = "styled-compiler";
  const alternateTarball = `${origin}/${packageName}/-/styled-compiler-${version}.tgz`;
  const alternateAttestations = `${origin}/-/npm/v1/attestations/@susanbdev%2fstyled-compiler@${version}`;
  const metadata = Response.json({
    name: packageName, version,
    dist: { integrity, tarball: alternateTarball, attestations: { url: alternateAttestations, provenance: { predicateType } } },
  });
  assert.equal(await verifyRegistry({ ...request, packageName, packageDirectory }, {
    fetchRegistry: serve(
      [`${origin}/@susanbdev%2fstyled-compiler/${version}`, metadata],
      [alternateTarball, new Response(archive)],
      [alternateAttestations, Response.json({ attestations: [{ predicateType }] })],
    ),
    authenticate: async (release: { packageName: string; packageDirectory: string }) => {
      assert.equal(release.packageName, packageName);
      assert.equal(release.packageDirectory, packageDirectory);
    },
  }), "verified");
});

test("a report without a verified provenance bundle cannot authenticate a release", () => {
  const release = { version, hexDigest, repository, commit };
  assert.throws(() => verifyAttestation({ invalid: [{}], missing: [] }, release), /did not verify all/);
  assert.throws(() => verifyAttestation({ invalid: [], missing: [], verified: [] }, release), /exact npm package version/);
  const statement = {
    _type: "https://in-toto.io/Statement/v1", predicateType,
    subject: [{ name: `pkg:npm/%40susanbdev/state@${version}`, digest: { sha512: "wrong archive" } }],
  };
  const report = {
    invalid: [], missing: [],
    verified: [{
      name, version, registry: `${origin}/`,
      attestationBundles: [{
        predicateType,
        bundle: { dsseEnvelope: {
          payloadType: "application/vnd.in-toto+json",
          payload: Buffer.from(JSON.stringify(statement)).toString("base64"),
        } },
      }],
    }],
  };
  assert.throws(() => verifyAttestation(report, release), /does not cover the release archive/);
  statement.subject[0]!.digest.sha512 = hexDigest;
  report.verified[0]!.attestationBundles[0]!.bundle.dsseEnvelope.payload = Buffer.from(JSON.stringify(statement)).toString("base64");
  assert.throws(() => verifyAttestation(report, release), /does not identify the expected release source/);
});

// Public Fulcio leaf from the provenance of @sigstore/verify@4.1.5. The npm
// auditor verifies the signature before the production code inspects a leaf.
const publicLeaf = [
  "MIIG1jCCBl2gAwIBAgIUWrpGG/OvOUIVn4A/wemgSiw3eNwwCgYIKoZIzj0EAwMwNzEVMBMGA1UE",
  "ChMMc2lnc3RvcmUuZGV2MR4wHAYDVQQDExVzaWdzdG9yZS1pbnRlcm1lZGlhdGUwHhcNMjYxMjA5",
  "MTg0NDAzWhcNMjYxMjA5MTg1NDAzWjAAMFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEu+p/Mv7A",
  "l/U6lrqDZ+AclvIFWLDt7sQO2oN88YnXDmEF+So149X5v8TpGio8zzlm5xMIVhyKw2hlypSq7r8E",
  "saOCBXwwggV4MA4GA1UdDwEB/wQEAwIHgDATBgNVHSUEDDAKBggrBgEFBQcDAzAfBgNVHSMEGDAW",
  "gBTf0+nPViQRlvmo2OkoVaLGLhhkPzBjBgNVHREBAf8EWTBXhlVodHRwczovL2dpdGh1Yi5jb20v",
  "c2lnc3RvcmUvc2lnc3RvcmUtanMvLmdpdGh1Yi93b3JrZmxvd3MvcmVsZWFzZS55bWxAcmVmcy9o",
  "ZWFkcy9tYWluMDkGCisGAQQBg78wAQEEK2h0dHBzOi8vdG9rZW4uYWN0aW9ucy5naXRodWJ1c2Vy",
  "Y29udGVudC5jb20wEgYKKwYBBAGDvzABAgQEcHVzaDA2BgorBgEEAYO/MAEDBCg3OTI1YTE5Njc4",
  "YzljOTljNjYzM2MwY2I1YzFjNGFhODE1NjQ3NDM5MBUGCisGAQQBg78wAQQEB1JlbGVhc2UwIgYK",
  "KwYBBAGDvzABBQQUc2lnc3RvcmUvc2lnc3RvcmUtanMwHQYKKwYBBAGDvzABBgQPcmVmcy9oZWFk",
  "cy9tYWluMDsGCisGAQQBg78wAQgELQwraHR0cHM6Ly90b2tlbi5hY3Rpb25zLmdpdGh1YnVzZXJj",
  "b250ZW50LmNvbTBlBgorBgEEAYO/MAEJBFcMVWh0dHBzOi8vZ2l0aHViLmNvbS9zaWdzdG9yZS9z",
  "aWdzdG9yZS1qcy8uZ2l0aHViL3dvcmtmbG93cy9yZWxlYXNlLnltbEByZWZzL2hlYWRzL21haW4w",
  "OAYKKwYBBAGDvzABCgQqDCg3OTI1YTE5Njc4YzljOTljNjYzM2MwY2I1YzFjNGFhODE1NjQ3NDM5",
  "MB0GCisGAQQBg78wAQsEDwwNZ2l0aHViLWhvc3RlZDA3BgorBgEEAYO/MAEMBCkMJ2h0dHBzOi8v",
  "Z2l0aHViLmNvbS9zaWdzdG9yZS9zaWdzdG9yZS1qczA4BgorBgEEAYO/MAENBCoMKDc5MjVhMTk2",
  "NzhjOWM5OWM2NjMzYzBjYjVjMWM0YWE4MTU2NDc0MzkwHwYKKwYBBAGDvzABDgQRDA9yZWZzL2hl",
  "YWRzL21haW4wGQYKKwYBBAGDvzABDwQLDAk0OTU1NzQ1NTUwKwYKKwYBBAGDvzABEAQdDBtodHRw",
  "czovL2dpdGh1Yi5jb20vc2lnc3RvcmUwGAYKKwYBBAGDvzABEQQKDAg3MTA5NjM1MzBlBgorBgEE",
  "AYO/MAESBFcMVWh0dHBzOi8vZ2l0aHViLmNvbS9zaWdzdG9yZS9zaWdzdG9yZS1qcy8uZ2l0aHVi",
  "L3dvcmtmbG93cy9yZWxlYXNlLnltbEByZWZzL2hlYWRzL21haW4wOAYKKwYBBAGDvzABEwQqDCg3",
  "OTI1YTE5Njc4YzljOTljNjYzM2MwY2I1YzFjNGFhODE1NjQ3NDM5MBQGCisGAQQBg78wARQEBgwE",
  "cHVzaDBbBgorBgEEAYO/MAEVBE0MS2h0dHBzOi8vZ2l0aHViLmNvbS9zaWdzdG9yZS9zaWdzdG9y",
  "ZS1qcy9hY3Rpb25zL3J1bnMvNDgzNzczMDk3ODQvYXR0ZW1wdHMvMTAWBgorBgEEAYO/MAEWBAgM",
  "BnB1YmxpYzA9BgorBgEEAYO/MAEYBC8MLXJlcG86c2lnc3RvcmUvc2lnc3RvcmUtanM6cmVmOnJl",
  "ZnMvaGVhZHMvbWFpbjCBiwYKKwYBBAHWeQIEAgR9BHsAeQB3AN09MGrGxxEyYxkeHJlnNwKiSl64",
  "3jyt/4eKcoAvKe6OAAABolwerEAAAAQDAEgwRgIhAKfLPy6D5TaCzVbWzDsrRZPdGHOzGy51jvus",
  "0GnwK4rOAiEAlzxCt0864zenLwP6GGeWCG8QXWP5PuHO3QlpP6f2a4AwCgYIKoZIzj0EAwMDZwAw",
  "ZAIwCrdNI10JrfMk0puk5+JqSyJmHnKNEbxnfyAmb0vIlukirHsLoKaEIVwYqmynyNHGAjBcyzYX",
  "D83KfL+i49Qv4gCezMy3aHofLXJut17Df4Q2J7ju1UVZl3RVOOXQjGmfXhc=",
].join("");

test("checks GitHub workflow identity and issuer-bound commit from a Fulcio leaf", () => {
  const material = { certificate: { rawBytes: publicLeaf } };
  const signer = {
    repository: "https://github.com/sigstore/sigstore-js",
    workflow: ".github/workflows/release.yml",
    sourceRef: "refs/heads/main",
    commit: "7925a19678c9c99c6633c0cb5c1c4aa815647439",
  };
  verifyCertificate(material, signer);
  assert.throws(() => verifyCertificate(material, { ...signer, workflow: ".github/workflows/other.yml" }), /signer is not the release workflow/);
  assert.throws(() => verifyCertificate(material, { ...signer, commit }), /unexpected source repository, ref, or commit/);
  assert.throws(() => verifyCertificate({}, signer), /lacks a signer certificate/);
});
