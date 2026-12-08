import fs from "fs";
import path from "path";
import prisma from "../config/db.js";

const PRIVATE_DIR = path.resolve(
  process.env.PRIVATE_DOCUMENT_DIR || "private_claim_documents",
);

export const downloadChecklistDocument = async (req, res, next) => {
  try {
    const { claimId, documentId, versionId } = req.params;

    const settings = await prisma.systemSettings.findUnique({
      where: { key: "singleton" },
    });

    if (settings?.doc_allow_download === false) {
      return res.status(403).json({
        success: false,
        message: "Document downloads are disabled.",
      });
    }

    const version = await prisma.claimChecklistDocumentVersion.findFirst({
      where: {
        id: versionId,
        checklist_document_id: documentId,
        is_deleted: false,
        checklist_document: {
          claim_id: claimId,
          is_deleted: false,
          claim: { is_deleted: false },
        },
      },
    });

    if (!version) {
      return res.status(404).json({
        success: false,
        message: "Document file not found.",
      });
    }

    const filePath = path.resolve(version.storage_path);
    const relative = path.relative(PRIVATE_DIR, filePath);

    if (relative.startsWith("..") || path.isAbsolute(relative)) {
      return res.status(403).json({
        success: false,
        message: "Invalid document storage path.",
      });
    }

    await fs.promises.access(filePath, fs.constants.R_OK);

    res.setHeader("X-Content-Type-Options", "nosniff");

    return res.download(filePath, version.original_filename);
  } catch (error) {
    if (error.code === "ENOENT") {
      return res.status(404).json({
        success: false,
        message: "Stored document file is missing.",
      });
    }
    next(error);
  }
};
