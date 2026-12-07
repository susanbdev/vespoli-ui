const form = document.querySelector("#account-settings");
const consent = document.querySelector("#account-consent");
const status = document.querySelector("#account-status");

form.addEventListener("submit", (event) => {
  event.preventDefault();
  status.textContent = consent.checked
    ? "Valid settings with diagnostic sharing enabled. Demo only."
    : "Valid settings with diagnostic sharing disabled. Demo only.";
});
form.addEventListener("reset", () => { status.textContent = ""; });
