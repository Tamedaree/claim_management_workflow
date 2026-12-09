import express from "express";
import uploadClaimDocument from "../middleware/uploadClaimDocument.js";
import { uploadChecklistDocument } from "../controllers/claimChecklistUploadController.js";
import {
  initializeClaimChecklist,
  getClaimChecklist,
} from "../controllers/claimDocumentChecklistController.js";

import { deleteChecklistFile } from "../controllers/claimChecklistFileDeleteController.js";

import {
  markDocumentNotApplicable,
  markDocumentApplicable,
} from "../controllers/claimDocumentChecklistController.js";

import { downloadChecklistDocument } from "../controllers/claimChecklistFileController.js";

import {
  updateChecklistDocument,
  deleteChecklistDocument,
} from "../controllers/claimDocumentChecklistController.js";

import { updateDocumentReceivedStatus } from "../controllers/claimDocumentChecklistController.js";

import { protect } from "../middleware/auth.js";
import { authorize } from "../middleware/authorize.js";

const router = express.Router();

router.use(protect);

// Secretary opens the checklist for an existing claim.
// Reopening preserves the existing checklist.
router.post(
  "/:claimId/initialize",
  authorize(
    "admin",
    "secretary",
    "claim_adjuster",
    "claim_manager",
    "gio_claim_manager",
    "director",
  ),
  initializeClaimChecklist,
);

// Authorized authenticated users can view the checklist.
router.get("/:claimId", getClaimChecklist);

router.post(
  "/:claimId/:documentId/upload",
  authorize(
    "admin",
    "secretary",
    "claim_adjuster",
    "claim_manager",
    "gio_claim_manager",
    "director",
  ),
  uploadClaimDocument,
  uploadChecklistDocument,
);

router.patch(
  "/:claimId/:documentId/not-applicable",
  authorize(
    "admin",
    "secretary",
    "claim_adjuster",
    "claim_manager",
    "gio_claim_manager",
    "director",
  ),
  markDocumentNotApplicable,
);

router.patch(
  "/:claimId/:documentId/applicable",
  authorize(
    "admin",
    "secretary",
    "claim_adjuster",
    "claim_manager",
    "gio_claim_manager",
    "director",
  ),
  markDocumentApplicable,
);

router.get("/:claimId/:documentId/files/:versionId", downloadChecklistDocument);

router.delete(
  "/:claimId/:documentId/files/:versionId",
  authorize(
    "admin",
    "claim_manager",
    "gio_claim_manager",
    "director",
    "senior_director",
    "chief_of_gio",
    "ceo",
  ),
  deleteChecklistFile,
);

router.patch(
  "/:claimId/:documentId",
  authorize(
    "admin",
    "claim_manager",
    "gio_claim_manager",
    "director",
    "senior_director",
    "chief_of_gio",
    "ceo",
  ),
  updateChecklistDocument,
);

router.delete(
  "/:claimId/:documentId",
  authorize(
    "admin",
    "claim_manager",
    "gio_claim_manager",
    "director",
    "senior_director",
    "chief_of_gio",
    "ceo",
  ),
  deleteChecklistDocument,
);

router.patch(
  "/:claimId/:documentId/received",
  authorize(
    "admin",
    "secretary",
    "claim_adjuster",
    "claim_manager",
    "gio_claim_manager",
    "director",
    "senior_director",
    "chief_of_gio",
    "ceo",
  ),
  updateDocumentReceivedStatus,
);

export default router;
