import fs from "fs/promises";
import path from "path";
import crypto from "crypto";
import { randomUUID } from "crypto";
import prisma from "../config/db.js";

const PRIVATE_DIR = path.resolve(
  process.env.PRIVATE_DOCUMENT_DIR || "private_claim_documents",
);

const UPLOAD_ROLES = [
  "admin",
  "secretary",
  "claim_adjuster",
  "claim_manager",
  "gio_claim_manager",
  "director",
];

const MANAGE_ROLES = [
  "admin",
  "claim_manager",
  "gio_claim_manager",
  "director",
  "senior_director",
  "chief_of_gio",
  "ceo",
];

export const uploadChecklistDocument = async (req, res, next) => {
  let savedPath;

  try {
    const { claimId, documentId } = req.params;
    const { remarks } = req.body;
    const role = req.user.role;

    if (!UPLOAD_ROLES.includes(role) && !MANAGE_ROLES.includes(role)) {
      return res.status(403).json({
        success: false,
        message: "You are not allowed to upload claim documents.",
      });
    }

    const document = await prisma.claimChecklistDocument.findFirst({
      where: {
        id: documentId,
        claim_id: claimId,
        is_deleted: false,
        claim: { is_deleted: false },
      },
      include: {
        versions: {
          where: { is_current: true, is_deleted: false },
        },
      },
    });

    if (!document) {
      return res.status(404).json({
        success: false,
        message: "Checklist document not found.",
      });
    }

    const isReplacement = document.versions.length > 0;
    const isManager = MANAGE_ROLES.includes(role);

    // Secretary can upload initially, but cannot replace.
    if (isReplacement && !isManager) {
      return res.status(403).json({
        success: false,
        message: "Only authorized management can replace uploaded documents.",
      });
    }

    const settings = await prisma.systemSettings.findUnique({
      where: { key: "singleton" },
    });

    if (isReplacement && settings?.doc_allow_replace === false) {
      return res.status(403).json({
        success: false,
        message: "Replacing uploaded documents is disabled.",
      });
    }

    if (
      isReplacement &&
      settings?.doc_require_remarks_on_change !== false &&
      !remarks?.trim()
    ) {
      return res.status(400).json({
        success: false,
        message: "Please provide a reason for replacing this document.",
      });
    }

    const folder = path.join(PRIVATE_DIR, claimId);
    await fs.mkdir(folder, { recursive: true });

    const storedFilename = `${randomUUID()}.${req.documentExtension}`;
    savedPath = path.join(folder, storedFilename);

    await fs.writeFile(savedPath, req.file.buffer, { flag: "wx" });

    const fileHash = crypto
      .createHash("sha256")
      .update(req.file.buffer)
      .digest("hex");

    const result = await prisma.$transaction(async (tx) => {
      const latest = await tx.claimChecklistDocumentVersion.findFirst({
        where: { checklist_document_id: documentId },
        orderBy: { version_number: "desc" },
      });

      await tx.claimChecklistDocumentVersion.updateMany({
        where: {
          checklist_document_id: documentId,
          is_current: true,
        },
        data: { is_current: false },
      });

      const version = await tx.claimChecklistDocumentVersion.create({
        data: {
          checklist_document_id: documentId,
          version_number: (latest?.version_number || 0) + 1,
          storage_path: savedPath,
          original_filename: req.file.originalname,
          stored_filename: storedFilename,
          mime_type: req.file.mimetype,
          file_extension: req.documentExtension,
          file_size: req.file.size,
          file_hash: fileHash,
          remarks: remarks?.trim() || null,
          uploaded_by_id: req.user.id,
          uploaded_by_name: req.user.email,
          uploaded_by_role: role,
          is_current: true,
        },
      });

      await tx.claimChecklistDocument.update({
        where: { id: documentId },
        data: {
          status: "Received",
          received_at: new Date(),
          received_by_id: req.user.id,
          received_by_name: req.user.email,
          remarks: remarks?.trim() || null,
        },
      });

      await tx.claimChecklistAuditLog.create({
        data: {
          claim_id: claimId,
          checklist_document_id: documentId,
          action: isReplacement ? "DOCUMENT_REPLACED" : "DOCUMENT_RECEIVED",
          actor_id: req.user.id,
          actor_name: req.user.email,
          actor_role: role,
          old_values: latest
            ? { version_number: latest.version_number }
            : undefined,
          new_values: {
            version_number: version.version_number,
            filename: req.file.originalname,
            file_size: req.file.size,
          },
          remarks: remarks?.trim() || null,
          ip_address: req.ip,
          user_agent: req.get("user-agent"),
        },
      });

      return version;
    });

    return res.status(201).json({
      success: true,
      message: isReplacement
        ? "Document replaced successfully."
        : "Document uploaded successfully.",
      data: {
        id: result.id,
        version_number: result.version_number,
        original_filename: result.original_filename,
      },
    });
  } catch (error) {
    if (savedPath) {
      await fs.unlink(savedPath).catch(() => {});
    }
    next(error);
  }
};
