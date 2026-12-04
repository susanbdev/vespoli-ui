import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createVNode, loadModule, mountElement } from "./markup.ts";

const selection = await loadModule("selection");
const a11y = await loadModule("a11y");

describe("selection -- Combobox, Listbox, Option, Autocomplete, Typeahead, MultiSelect", () => {
  it("wires ARIA 1.2 combobox, listbox, and option attributes accurately", () => {
    const { el: combo } = mountElement(
      createVNode(selection.Combobox, {
        expanded: true,
        controlsId: "env-list",
        activeOptionId: "opt-prod",
        compact: true,
        invalid: true,
        value: "prod"
      })
    );
    assert.equal(combo.tagName, "INPUT");
    assert.equal(combo.getAttribute("role"), "combobox");
    assert.equal(combo.getAttribute("aria-expanded"), "true");
    assert.equal(combo.getAttribute("aria-controls"), "env-list");
    assert.equal(combo.getAttribute("aria-activedescendant"), "opt-prod");
    assert.equal(combo.getAttribute("aria-invalid"), "true");
    assert.equal(combo.className, "vui-combobox vui-combobox--compact");

    const { el: listbox } = mountElement(
      createVNode(selection.Listbox, {
        id: "env-list",
        multiselectable: true,
        floating: true,
        children: [
          createVNode(selection.Option, {
            id: "opt-prod",
            selected: true,
            highlighted: true,
            children: "Production"
          }),
          createVNode(selection.Option, {
            id: "opt-disabled",
            disabled: true,
            children: "Archived"
          })
        ]
      })
    );
    assert.equal(listbox.tagName, "UL");
    assert.equal(listbox.getAttribute("role"), "listbox");
    assert.equal(listbox.getAttribute("aria-multiselectable"), "true");
    assert.equal(listbox.className, "vui-listbox vui-listbox--floating");

    const firstOpt = listbox.elementChildren[0]!;
    assert.equal(firstOpt.tagName, "LI");
    assert.equal(firstOpt.getAttribute("role"), "option");
    assert.equal(firstOpt.getAttribute("aria-selected"), "true");
    assert.equal(firstOpt.getAttribute("data-highlighted"), "true");

    let clickedDisabled = false;
    const secondOpt = mountElement(
      createVNode(selection.Option, {
        disabled: true,
        onClick: () => {
          clickedDisabled = true;
        },
        children: "Archived"
      })
    ).el;
    assert.equal(secondOpt.listeners.get("click"), undefined);
    assert.equal(clickedDisabled, false);
  });

  it("renders Autocomplete, Typeahead, and MultiSelect compositions", () => {
    const { el: auto } = mountElement(createVNode(selection.Autocomplete, {}));
    assert.equal(auto.tagName, "DIV");
    assert.equal(auto.getAttribute("data-vui-autocomplete"), "true");
    assert.equal(auto.className, "vui-autocomplete");

    const { el: ta } = mountElement(
      createVNode(selection.Typeahead, { inlineCompletion: true, compact: true })
    );
    assert.equal(ta.tagName, "INPUT");
    assert.equal(ta.getAttribute("aria-autocomplete"), "both");
    assert.equal(ta.className, "vui-typeahead vui-typeahead--compact");

    const { el: ms } = mountElement(
      createVNode(selection.MultiSelect, { invalid: true })
    );
    assert.equal(ms.tagName, "DIV");
    assert.equal(ms.getAttribute("role"), "group");
    assert.equal(ms.getAttribute("aria-invalid"), "true");
    assert.equal(ms.className, "vui-multi-select vui-multi-select--invalid");
  });

  it("operates filterOptions and resolveComboboxKey deterministically", () => {
    const items = ["Verdant", "Editorial", "Expressive", "Dense"];
    assert.deepEqual(
      a11y.filterOptions(items, "  ed ", (s: string) => s),
      ["Editorial"]
    );

    const openStep = a11y.resolveComboboxKey("ArrowDown", -1, 4, false);
    assert.deepEqual(openStep, { nextIndex: 0, nextOpen: true, action: "open" });

    const navStep = a11y.resolveComboboxKey("ArrowDown", 0, 4, true);
    assert.deepEqual(navStep, { nextIndex: 1, nextOpen: true, action: "navigate" });

    const commitStep = a11y.resolveComboboxKey("Enter", 1, 4, true);
    assert.deepEqual(commitStep, { nextIndex: 1, nextOpen: false, action: "commit" });

    const escStep = a11y.resolveComboboxKey("Escape", 1, 4, true);
    assert.deepEqual(escStep, { nextIndex: -1, nextOpen: false, action: "close" });
  });
});
