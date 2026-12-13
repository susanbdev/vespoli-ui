import assert from "node:assert/strict";
import test from "node:test";
import { checkRules } from "../scripts/release/check-rules.mjs";

const expected = {
  repository: "susanbdev/vespoli-ui",
  repositoryId: 1455515324,
  ownerId: 355701240,
  namespace: "state"
};
const repository = {
  id: expected.repositoryId,
  full_name: expected.repository,
  owner: { id: expected.ownerId, type: "Organization", login: "susanbdev" }
};
const time = "2026-12-12T01:02:03.123Z";
const proof = `Release-Tag-Rules-v1: 1455515324/state creation=1@${time} immutability=2@${time}`;

function createRulesets() {
  return [
    {
      id: 1,
      updated_at: time,
      target: "tag",
      enforcement: "active",
      source_type: "Organization",
      source: "susanbdev",
      conditions: { ref_name: { include: ["refs/tags/state/v*"], exclude: [] as string[] } },
      rules: [{ type: "creation" }],
      bypass_actors: [{ actor_type: "OrganizationAdmin", bypass_mode: "always" }]
    },
    {
      id: 2,
      updated_at: time,
      target: "tag",
      enforcement: "active",
      source_type: "Organization",
      source: "susanbdev",
      conditions: { ref_name: { include: ["~ALL"], exclude: [] as string[] } },
      rules: [{ type: "update" }, { type: "deletion" }],
      bypass_actors: []
    }
  ] as const;
}

function annotate(message: string, suffix = "", name = "state/v1.2.3") {
  return `object ${"a".repeat(40)}\ntype commit\ntag ${name}\n\n${message}\n-----BEGIN PGP SIGNATURE-----\n${suffix}\n-----END PGP SIGNATURE-----\n`;
}

test("snapshots a creation allowlist and an immutable tag ruleset for exact repository and owner IDs", () => {
  assert.equal(checkRules(expected, repository, createRulesets()), proof);
  assert.throws(() => checkRules(expected, { ...repository, id: 3 }, createRulesets()), /identity/);
  assert.throws(() => checkRules(expected, { ...repository, owner: { ...repository.owner, id: 3 } }, createRulesets()), /identity/);
});

test("requires full bypass metadata when snapshotting and accepts unchanged proof with read-only details", () => {
  const visibleRules = createRulesets().map(({ bypass_actors, ...rule }) => rule);
  assert.throws(() => checkRules(expected, repository, visibleRules), /requires ruleset write access/);
  assert.equal(checkRules(expected, repository, visibleRules, annotate(`Release 1.2.3\n\n${proof}`)), proof);
});

test("rejects moved or edited rulesets even when the release namespace stays protected", () => {
  const [creation, immutability] = createRulesets();
  const edited = { ...creation, updated_at: "2026-12-12T01:02:03.124Z" };
  assert.throws(() => checkRules(expected, repository, [edited, immutability], annotate(proof)), /differs from the signed snapshot/);
  assert.throws(() => checkRules(expected, repository, [creation, { ...immutability, id: 3 }], annotate(proof)), /differs from the signed snapshot/);
});

test("requires exact creation coverage, active rules, and immutable update and deletion for every release tag", () => {
  const [creation, immutability] = createRulesets();
  const narrowed = { ...creation, conditions: { ref_name: { include: ["refs/tags/state/v1.*"], exclude: [] } } };
  const excluded = { ...immutability, conditions: { ref_name: { include: ["~ALL"], exclude: ["refs/tags/state/v1.2.3"] } } };
  assert.throws(() => checkRules(expected, repository, [narrowed, immutability]), /Missing active creation/);
  assert.throws(() => checkRules(expected, repository, [creation, excluded], annotate(proof)), /immutability ruleset differs/);
  assert.throws(() => checkRules(expected, repository, [creation, { ...immutability, enforcement: "evaluate" }]), /Missing active immutability/);
  assert.throws(() => checkRules(expected, repository, [creation, { ...immutability, rules: [{ type: "deletion" }] }]), /Missing active immutability/);
});

test("requires inherited rules from the enrolled organization and limits the owner bypass to creation", () => {
  const [creation, immutability] = createRulesets();
  const repositoryOwned = { ...creation, source_type: "Repository" };
  const foreign = { ...immutability, source: "other-organization" };
  const combined = { ...creation, rules: [...creation.rules, { type: "update" }, { type: "deletion" }] };
  assert.throws(() => checkRules(expected, repository, [repositoryOwned, immutability]), /Missing active creation/);
  assert.throws(() => checkRules(expected, repository, [creation, foreign], annotate(proof)), /immutability ruleset differs/);
  assert.throws(() => checkRules(expected, repository, [combined, immutability], annotate(proof)), /creation ruleset differs/);
});

test("checks any visible repository selector against the enrolled repository", () => {
  const [creation, immutability] = createRulesets();
  const scopeId = { ...creation, conditions: {
    ...creation.conditions, repository_id: { repository_ids: [expected.repositoryId] }
  } };
  const scopeName = { ...immutability, conditions: {
    ...immutability.conditions, repository_name: { include: ["vespoli-ui"], exclude: ["other-repository"] }
  } };
  assert.equal(checkRules(expected, repository, [scopeId, scopeName], annotate(proof)), proof);

  const wrongId = { ...scopeId, conditions: {
    ...scopeId.conditions, repository_id: { repository_ids: [1] }
  } };
  const excluded = { ...scopeName, conditions: {
    ...scopeName.conditions, repository_name: { include: ["~ALL"], exclude: ["Vespoli-UI"] }
  } };
  const property = { ...immutability, conditions: {
    ...immutability.conditions, repository_property: { include: [{ name: "release", property_values: ["yes"] }], exclude: [] }
  } };
  assert.throws(() => checkRules(expected, repository, [wrongId, immutability], annotate(proof)), /creation ruleset differs/);
  assert.throws(() => checkRules(expected, repository, [creation, excluded], annotate(proof)), /immutability ruleset differs/);
  assert.throws(() => checkRules(expected, repository, [creation, property], annotate(proof)), /immutability ruleset differs/);
});

test("rejects a visible bypass override even when the signed timestamps match", () => {
  const [creation, immutability] = createRulesets();
  const integration = { actor_type: "Integration", actor_id: 3, bypass_mode: "always" };
  const extra = { ...creation, bypass_actors: [...creation.bypass_actors, integration] };
  const writable = { ...immutability, bypass_actors: [creation.bypass_actors[0]] };
  assert.throws(() => checkRules(expected, repository, [extra, immutability], annotate(proof)), /Unsafe bypass actors/);
  assert.throws(() => checkRules(expected, repository, [creation, writable], annotate(proof)), /Unsafe bypass actors/);
});

test("requires one canonical proof inside the signed annotation for the exact release namespace", () => {
  const rulesets = createRulesets();
  assert.throws(() => checkRules(expected, repository, rulesets, annotate("Release 1.2.3", proof)), /must contain one/);
  assert.throws(() => checkRules(expected, repository, rulesets, annotate(`${proof}\n${proof}`)), /must contain one/);
  assert.throws(() => checkRules(expected, repository, rulesets, annotate(proof.replace("/state", "/ui"))), /must contain one/);
  assert.throws(() => checkRules(expected, repository, rulesets, annotate(proof.replace(time, "2026-02-31T01:02:03.123Z"))), /Invalid ruleset timestamp/);
  assert.equal(checkRules(expected, repository, rulesets, annotate(proof, "", "state/v1.2.3-rc.1")), proof);
  assert.throws(() => checkRules(expected, repository, rulesets, annotate(proof, "", "state/v1-test")), /release version/);
  assert.throws(() => checkRules(expected, repository, rulesets, annotate(proof, "", "ui/v1.2.3")), /release namespace/);
  assert.throws(() => checkRules(expected, repository, rulesets, annotate(proof).replace("PGP SIGNATURE", "SSH SIGNATURE")), /signed annotated/);
});
