function normalizeRegistrationType(value) {
  return String(value || "")
    .trim()
    .replace(/[\s-]+/g, "_")
    .toLowerCase();
}

function toAmount(value, fallback = 0) {
  if (value === null || value === undefined || value === "") {
    return fallback;
  }

  const amount = Number(value);
  return Number.isFinite(amount) ? amount : fallback;
}

export function claimApprovalAmountRow(c) {
  const registrationData =
    c.registration_data && typeof c.registration_data === "object"
      ? c.registration_data
      : {};

  // Normal approval amounts
  const reserved = toAmount(c.claim_amount);

  const finalApproved = toAmount(c.final_approval_amount, reserved);

  // Additional approval amounts
  const previousApproved = toAmount(
    registrationData.previous_claim_amount,
    finalApproved,
  );

  const additionalApproval = toAmount(
    registrationData.additional_approval_amount,
  );

  const additionalApproved =
    registrationData.additional_approved_amount !== null &&
    registrationData.additional_approved_amount !== undefined &&
    registrationData.additional_approved_amount !== ""
      ? toAmount(registrationData.additional_approved_amount)
      : additionalApproval > 0
        ? previousApproved + additionalApproval
        : finalApproved;

  const remarks =
    typeof c.remarks === "string" && c.remarks.trim() ? c.remarks.trim() : "—";

  return {
    id: c.id,
    claim_reference: c.claim_reference || "—",
    claim_number: c.claim_number || "—",
    policy_number: c.policy_number || "—",

    plate_number:
      c.plate_number ||
      c.vehicle_plate_number ||
      registrationData.plate_number ||
      "—",

    insured: c.claimant_name || "—",
    originating_office: c.originating_office || "—",

    responsible:
      c.current_owner_name ||
      (c.current_approver_role && c.current_approver_role !== "None"
        ? String(c.current_approver_role).replace(/_/g, " ")
        : "—"),

    reserved_claim_amount: reserved,
    final_approved_amount: finalApproved,
    difference_amount: finalApproved - reserved,

    previous_approved_amount: previousApproved,
    additional_approval_amount: additionalApproval,
    additional_approved_amount: additionalApproved,

    additional_difference_amount:
      additionalApproval > 0 ? additionalApproved - previousApproved : 0,

    remarks,
  };
}

export function buildClaimApprovalAmountVarianceRows(claims = []) {
  return claims
    .filter(
      (c) =>
        normalizeRegistrationType(c.registration_type) === "claim_for_approval",
    )
    .map(claimApprovalAmountRow)
    .sort((a, b) =>
      String(a.claim_reference).localeCompare(String(b.claim_reference)),
    );
}
