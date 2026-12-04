import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createVNode, fireListener, loadModule, mountElement } from "./markup.ts";

const forms = await loadModule("forms");
const controls = await loadModule("controls");

describe("forms -- Form, Fieldset, Legend, ErrorSummary", () => {
  it("composes Form, Fieldset, Legend, Field, Label, Input, and Button as semantic HTML", () => {
    let submitted = false;
    const { el } = mountElement(
      createVNode(forms.Form, {
        density: "comfortable",
        invalid: true,
        onSubmit: (ev: { preventDefault?: () => void }) => {
          ev.preventDefault?.();
          submitted = true;
        },
        children: createVNode(forms.Fieldset, {
          children: [
            createVNode(forms.Legend, { children: "Account details" }),
            createVNode(controls.Field, {
              children: [
                createVNode(controls.Label, { htmlFor: "email", children: "Email" }),
                createVNode(controls.Input, {
                  id: "email",
                  name: "email",
                  type: "email",
                  required: true
                })
              ]
            })
          ]
        })
      })
    );
    assert.equal(el.tagName, "FORM");
    assert.equal(
      el.className,
      "vui-form vui-form--density-comfortable vui-forms__danger"
    );
    assert.equal(el.getAttribute("aria-invalid"), "true");
    assert.equal(el.elementChildren[0]?.tagName, "FIELDSET");
    assert.equal(el.elementChildren[0]?.elementChildren[0]?.tagName, "LEGEND");
    fireListener(el, "submit", {});
    assert.equal(submitted, true);
  });

  it("renders ErrorSummary as focusable alert section", () => {
    const { el } = mountElement(
      createVNode(forms.ErrorSummary, { children: "Please resolve 2 errors." })
    );
    assert.equal(el.tagName, "SECTION");
    assert.equal(el.getAttribute("role"), "alert");
    assert.equal(el.tabIndex, -1);
    assert.equal(el.className, "vui-error-summary");
  });
});

describe("forms -- Textarea, Radio, Switch, Range, FileInput", () => {
  it("renders Textarea, Radio, Switch, Range, and FileInput as native form controls", () => {
    const { el: ta } = mountElement(
      createVNode(forms.Textarea, {
        name: "notes",
        rows: 4,
        invalid: true,
        mono: true,
        resize: "none"
      })
    );
    assert.equal(ta.tagName, "TEXTAREA");
    assert.equal(ta.getAttribute("aria-invalid"), "true");
    assert.equal(ta.className, "vui-textarea vui-textarea--mono vui-textarea--resize-none");

    const { el: radio } = mountElement(
      createVNode(forms.Radio, { name: "tier", value: "pro", checked: true })
    );
    assert.equal(radio.tagName, "INPUT");
    assert.equal(radio.getAttribute("type"), "radio");
    assert.equal(radio.className, "vui-radio");

    const { el: sw } = mountElement(
      createVNode(forms.Switch, { checked: true, "aria-label": "Enable strict CSP" })
    );
    assert.equal(sw.tagName, "INPUT");
    assert.equal(sw.getAttribute("type"), "checkbox");
    assert.equal(sw.getAttribute("role"), "switch");
    assert.equal(sw.className, "vui-switch");

    const { el: range } = mountElement(
      createVNode(forms.Range, { min: 0, max: 100, value: 50, compact: true })
    );
    assert.equal(range.tagName, "INPUT");
    assert.equal(range.getAttribute("type"), "range");
    assert.equal(range.className, "vui-range vui-range--compact");

    const { el: file } = mountElement(
      createVNode(forms.FileInput, { accept: ".json", invalid: true })
    );
    assert.equal(file.tagName, "INPUT");
    assert.equal(file.getAttribute("type"), "file");
    assert.equal(file.getAttribute("aria-invalid"), "true");
    assert.equal(file.className, "vui-file-input");
  });
});
