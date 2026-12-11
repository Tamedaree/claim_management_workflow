const GIO_ROLE_HIERARCHY = [
  "secretary",
  "gio_principal_claim_officer",
  "gio_claim_manager",
  "claim_manager",
  "director",
  "senior_director",
  "chief_of_gio",
  "ceo",
];

export function canActOnGioStage(actorRole, stageRole) {
  const actor = String(actorRole || "").trim().toLowerCase();
  const stage = String(stageRole || "").trim().toLowerCase();

  if (actor === "admin" || actor === "system_admin") {
    return true;
  }

  if (!actor || !stage) {
    return false;
  }

  if (actor === stage) {
    return true;
  }

  const actorLevel = GIO_ROLE_HIERARCHY.indexOf(actor);
  const stageLevel = GIO_ROLE_HIERARCHY.indexOf(stage);

  return actorLevel !== -1 &&
    stageLevel !== -1 &&
    actorLevel > stageLevel;
}