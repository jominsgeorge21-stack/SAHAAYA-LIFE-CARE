/* ==========================================================================
   SAHAAYA — Shared REST API Client & Session Helper
   Script: js/api.js
   Connects HTML/CSS/JS frontend to the Django REST Framework backend.
   Automatically adapts when deployed on a static host (e.g. Netlify)
   without a connected Django API endpoint.
   ========================================================================== */

(() => {
  "use strict";

  const TOKEN_KEY = "sahaaya_token";
  const SESSION_KEY = "sahaaya_session";
  const API_BASE_KEY = "sahaaya_api_base";
  const STATIC_HOST_KEY = "sahaaya_static_host";

  function getConfiguredApiBase() {
    if (typeof window !== "undefined" && window.SAHAAYA_API_BASE) {
      return String(window.SAHAAYA_API_BASE).trim().replace(/\/+$/, "");
    }
    if (typeof document !== "undefined" && typeof document.querySelector === "function") {
      const meta = document.querySelector('meta[name="sahaaya-api-base"]');
      if (meta && meta.content) {
        return String(meta.content).trim().replace(/\/+$/, "");
      }
    }
    try {
      const stored = window.localStorage.getItem(API_BASE_KEY);
      if (stored) return String(stored).trim().replace(/\/+$/, "");
    } catch {
      // Ignore storage access errors
    }
    return "";
  }

  function isLocalHostEnv() {
    if (typeof window === "undefined" || !window.location) return true;
    const host = (window.location.hostname || "").toLowerCase();
    return host === "127.0.0.1" || host === "localhost" || host === "[::1]";
  }

  function isStaticPreviewPort() {
    if (typeof window === "undefined" || !window.location) return false;
    return (
      window.location.protocol === "file:" ||
      ["5500", "5501", "3000", "5173"].includes(window.location.port)
    );
  }

  function resolveApiBase() {
    const configured = getConfiguredApiBase();
    if (configured) return configured;

    if (
      typeof window !== "undefined" &&
      window.location &&
      window.location.protocol.startsWith("http") &&
      !isStaticPreviewPort()
    ) {
      return "";
    }
    return "http://127.0.0.1:8000";
  }

  function isSahaayaVercelDeployment() {
    const hostname =
      typeof window !== "undefined" && window.location
        ? window.location.hostname.toLowerCase()
        : "";
    return (
      hostname === "sahaaya-life-care.vercel.app" ||
      (hostname.startsWith("sahaaya-life-care-") && hostname.endsWith(".vercel.app"))
    );
  }

  function canUseStaticAdapter() {
    return (
      !isSahaayaVercelDeployment() &&
      !getConfiguredApiBase() &&
      (!isLocalHostEnv() || isStaticPreviewPort()) &&
      typeof window !== "undefined" &&
      Boolean(window.SahaayaStaticAdapter)
    );
  }

  function isStaticFallbackActive() {
    if (!canUseStaticAdapter()) return false;
    try {
      const host = (window.location && window.location.host) || "static";
      return window.sessionStorage && window.sessionStorage.getItem(STATIC_HOST_KEY) === host;
    } catch {
      return false;
    }
  }

  function markStaticFallbackActive() {
    if (!canUseStaticAdapter()) return;
    staticAdapterActive = true;
    try {
      const host = (window.location && window.location.host) || "static";
      if (window.sessionStorage) {
        window.sessionStorage.setItem(STATIC_HOST_KEY, host);
      }
    } catch {
      // Ignore storage access errors
    }
  }

  let staticAdapterActive = isStaticFallbackActive();

  function getCookie(name) {
    if (typeof document === "undefined" || !document.cookie) return "";
    const parts = document.cookie.split(";");
    for (const part of parts) {
      const trimmed = part.trim();
      if (trimmed.startsWith(`${name}=`)) {
        return decodeURIComponent(trimmed.slice(name.length + 1));
      }
    }
    return "";
  }

  function getToken() {
    return window.localStorage.getItem(TOKEN_KEY) || "";
  }

  function getSession() {
    try {
      const raw = window.localStorage.getItem(SESSION_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  }

  function setAuthSession(token, user) {
    if (token) {
      window.localStorage.setItem(TOKEN_KEY, token);
    }
    if (user) {
      const normalized = {
        id: user.id,
        email: user.email,
        fullName: user.full_name || user.fullName || "",
        phone: user.phone || "",
        location: user.location || "",
        role: user.role,
        approvalStatus: user.approval_status || user.approvalStatus || ""
      };
      window.localStorage.setItem(SESSION_KEY, JSON.stringify(normalized));
    }
  }

  function updateSessionUser(patch) {
    const current = getSession();
    if (!current) return;
    window.localStorage.setItem(SESSION_KEY, JSON.stringify({ ...current, ...patch }));
  }

  function clearAuthSession() {
    window.localStorage.removeItem(TOKEN_KEY);
    window.localStorage.removeItem(SESSION_KEY);
  }

  function extractErrorMessage(payload, statusCode) {
    if (!payload) return `Request failed (HTTP ${statusCode}).`;
    if (typeof payload === "string") return payload;
    if (payload.detail) return String(payload.detail);
    if (Array.isArray(payload.non_field_errors) && payload.non_field_errors.length > 0) {
      return String(payload.non_field_errors[0]);
    }
    for (const [field, val] of Object.entries(payload)) {
      if (Array.isArray(val) && val.length > 0) {
        return `${field.replace(/_/g, " ")}: ${val[0]}`;
      }
      if (typeof val === "string") {
        return `${field.replace(/_/g, " ")}: ${val}`;
      }
    }
    return `Request failed (HTTP ${statusCode}).`;
  }

  async function request(path, options = {}) {
    if (staticAdapterActive && canUseStaticAdapter()) {
      return window.SahaayaStaticAdapter.handle(path, options);
    }

    const base = resolveApiBase();
    const url = `${base}${path}`;
    const headers = new Headers(options.headers || {});
    if (!headers.has("Content-Type") && options.body && typeof options.body === "string") {
      headers.set("Content-Type", "application/json");
    }

    const method = (options.method || "GET").toUpperCase();
    if (!["GET", "HEAD", "OPTIONS", "TRACE"].includes(method) && base === "") {
      const csrfToken = getCookie("csrftoken");
      if (csrfToken && !headers.has("X-CSRFToken")) {
        headers.set("X-CSRFToken", csrfToken);
      }
    }

    const token = getToken();
    if (token && !options.skipAuth) {
      headers.set("Authorization", `Token ${token}`);
    }

    let response;
    try {
      response = await window.fetch(url, {
        ...options,
        headers,
        credentials: base === "" ? "same-origin" : "omit"
      });
    } catch {
      if (canUseStaticAdapter()) {
        markStaticFallbackActive();
        return window.SahaayaStaticAdapter.handle(path, options);
      }
      if (isSahaayaVercelDeployment()) {
        throw new Error("SAHAAYA is temporarily unable to reach its service. Please try again later.");
      }
      throw new Error(
        "Unable to reach the SAHAAYA Django server. Ensure 'python manage.py runserver' is running."
      );
    }

    const contentType = (response.headers.get("content-type") || "").toLowerCase();
    const isJson = contentType.includes("application/json");
    const isStaticNonJson =
      !isJson &&
      response.status !== 204 &&
      (response.ok || [403, 404, 405, 501].includes(response.status));

    if (isStaticNonJson && canUseStaticAdapter()) {
      markStaticFallbackActive();
      return window.SahaayaStaticAdapter.handle(path, options);
    }

    const data = isJson ? await response.json().catch(() => null) : await response.text().catch(() => "");

    if (!response.ok) {
      if (response.status === 401 && !options.skipAuth) {
        clearAuthSession();
      }
      const err = new Error(extractErrorMessage(data, response.status));
      err.status = response.status;
      err.payload = data;
      throw err;
    }

    return data;
  }

  function saveBlobToDownload(blob, filename) {
    const blobUrl = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = blobUrl;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(blobUrl);
  }

  async function downloadPdf(path, filename) {
    if (staticAdapterActive && canUseStaticAdapter()) {
      const fallbackBlob = await window.SahaayaStaticAdapter.handlePdfDownload(path);
      saveBlobToDownload(fallbackBlob, filename);
      return;
    }

    const base = resolveApiBase();
    const url = `${base}${path}`;
    const headers = new Headers();
    const token = getToken();
    if (token) {
      headers.set("Authorization", `Token ${token}`);
    }

    let response;
    try {
      response = await window.fetch(url, {
        headers,
        credentials: base === "" ? "same-origin" : "omit"
      });
    } catch {
      if (canUseStaticAdapter()) {
        markStaticFallbackActive();
        const fallbackBlob = await window.SahaayaStaticAdapter.handlePdfDownload(path);
        saveBlobToDownload(fallbackBlob, filename);
        return;
      }
      throw new Error("Unable to reach the SAHAAYA server for PDF generation.");
    }

    const contentType = (response.headers.get("content-type") || "").toLowerCase();
    const isStaticPdfFallback =
      !contentType.includes("application/pdf") &&
      !contentType.includes("application/json") &&
      (response.ok || [403, 404, 405, 501].includes(response.status));
    if (isStaticPdfFallback && canUseStaticAdapter()) {
      markStaticFallbackActive();
      const fallbackBlob = await window.SahaayaStaticAdapter.handlePdfDownload(path);
      saveBlobToDownload(fallbackBlob, filename);
      return;
    }

    if (!response.ok) {
      if (response.status === 401) {
        clearAuthSession();
      }
      let msg = `Unable to generate PDF (HTTP ${response.status}).`;
      try {
        const data = await response.json();
        msg = extractErrorMessage(data, response.status);
      } catch {
        // Keep default message
      }
      throw new Error(msg);
    }

    const blob = await response.blob();
    saveBlobToDownload(blob, filename);
  }

  window.SahaayaAPI = {
    request,
    downloadPdf,
    getToken,
    getSession,
    setAuthSession,
    updateSessionUser,
    clearAuthSession
  };
})();
