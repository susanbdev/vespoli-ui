import React, { StrictMode } from "react";
import { createRoot, hydrateRoot } from "react-dom/client";
import { ShowcaseApp, type ShowcaseProps } from "./showcase.tsx";

function bootstrapShowcase(): void {
  if (typeof document === "undefined") return;
  const host = document.getElementById("vui-showcase-root");
  if (!host) return;

  let initialProps: ShowcaseProps = {};
  const stateEl = document.getElementById("vui-showcase-props");
  if (stateEl?.textContent) {
    try {
      initialProps = JSON.parse(stateEl.textContent) as ShowcaseProps;
    } catch {
      initialProps = {};
    }
  }

  const appTree = (
    <StrictMode>
      <ShowcaseApp {...initialProps} />
    </StrictMode>
  );

  if (host.firstElementChild) {
    hydrateRoot(host, appTree);
  } else {
    createRoot(host).render(appTree);
  }
}

bootstrapShowcase();
