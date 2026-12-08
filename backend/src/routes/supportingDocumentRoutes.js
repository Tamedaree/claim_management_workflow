import express from "express";
import multer from "multer";
import path from "path";
import fs from "fs";

import { protect } from "../middleware/auth.js";
import { authorize } from "../middleware/authorize.js";

import {
  getSupportingDocuments,
  uploadSupportingDocuments,
  renameSupportingDocument,
  deleteSupportingDocument,
  viewSupportingDocument,
  downloadSupportingDocument,
} from "../controllers/supportingDocumentController.js";

const router = express.Router();

const uploadDir = path.join(process.cwd(), "uploads", "supporting documents");

fs.mkdirSync(uploadDir, { recursive: true });

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, uploadDir),
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname);
    cb(null, `${Date.now()}-${Math.round(Math.random() * 1e9)}${ext}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 10 * 1024 * 1024 },
});

const managers = [
  "admin",
  "claim_manager",
  "gio_claim_manager",
  "director",
  "senior_director",
  "chief_of_gio",
  "ceo",
];

router.use(protect);

router.get("/:id/supporting-documents", getSupportingDocuments);

router.post(
  "/:id/supporting-documents",
  upload.array("files", 10),
  uploadSupportingDocuments,
);

router.patch(
  "/:id/supporting-documents/:documentId",
  authorize(...managers),
  renameSupportingDocument,
);

router.delete(
  "/:id/supporting-documents/:documentId",
  authorize(...managers),
  deleteSupportingDocument,
);

router.get(
  "/:id/supporting-documents/:documentId/view",
  viewSupportingDocument,
);

router.get(
  "/:id/supporting-documents/:documentId/download",
  downloadSupportingDocument,
);

export default router;
