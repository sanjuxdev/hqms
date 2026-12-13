"use strict";

async function api(path, options = {}) {
  const response = await fetch(`/api${path}`, {
    headers: { "Content-Type": "application/json" },
    ...options,
  });
  const body = await response.json();
  if (!response.ok) {
    throw body.error || { code: "UNKNOWN", message: "Request failed" };
  }
  return body;
}

function showError(target, message) {
  const banner = document.getElementById(target);
  banner.textContent = message;
  banner.hidden = false;
}

function clearError(target) {
  const banner = document.getElementById(target);
  banner.textContent = "";
  banner.hidden = true;
}
