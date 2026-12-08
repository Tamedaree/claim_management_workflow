/** Policy: flexible reference styles */
export function isValidPolicyNumber(v) {
  const s = String(v || "").trim();
  if (!s) return true; // optional
  if (s.length > 80) return false;
  return /^[A-Za-z0-9][A-Za-z0-9\s\-/.]*$/.test(s);
}

/** Plate: e.g. 4-56324AA, AA/123456, AA 12345 */
export function isValidPlateNumber(v) {
  const s = String(v || "").trim();
  if (!s) return true; // required check is separate
  if (s.length < 2 || s.length > 30) return false;
  return /^[A-Za-z0-9][A-Za-z0-9\s\-/.]*$/.test(s);
}

/** Claim / case business number */
export function isValidClaimNumber(v) {
  const s = String(v || "").trim();
  if (!s) return true;
  if (s.length < 3 || s.length > 40) return false;
  return /^[A-Za-z0-9][A-Za-z0-9\-/]*$/.test(s);
}

/**
 * Parse amount from "80000", "80,000.50", "ETB 80 000", "50%", "50 %"
 * Returns { ok, value, isPercent } or { ok: false }
 */
export function parseClaimAmount(raw) {
  if (raw === "" || raw == null) return { ok: false, reason: "required" };
  let s = String(raw).trim();
  const isPercent = /%\s*$/.test(s) || /^%\s*/.test(s);
  s = s.replace(/%/g, "").trim();
  // strip currency words / symbols
  s = s.replace(/ETB|Birr|Br\.?|\$|€/gi, "").trim();
  s = s.replace(/\s/g, "").replace(/,/g, "");
  if (!/^-?\d+(\.\d+)?$/.test(s)) {
    return { ok: false, reason: "invalid" };
  }
  const value = Number(s);
  if (Number.isNaN(value)) return { ok: false, reason: "invalid" };
  if (value <= 0) return { ok: false, reason: "positive" };
  if (isPercent && value > 100) return { ok: false, reason: "percent" };
  return { ok: true, value, isPercent };
}
