import prisma from "../config/db.js";
import createClaimDocumentChecklistService from "../services/claimDocumentChecklistService.js";

const checklistService = createClaimDocumentChecklistService(prisma);

const MANAGE_ROLES = [
  "admin",
  "claim_manager",
  "gio_claim_manager",
  "director",
  "senior_director",
  "chief_of_gio",
  "ceo",
];

const requireManager = (req) => {
  if (!MANAGE_ROLES.includes(req.user.role)) {
    const error = new Error(
      "You are not authorized to manage checklist documents.",
    );
    error.statusCode = 403;
    throw error;
  }
};

const getAuditInfo = (req) => ({
  actor_id: req.user.id,
  actor_name: req.user.email,
  actor_role: req.user.role,
  ip_address: req.ip,
  user_agent: req.get("user-agent"),
});

const requireReason = async (remarks) => {
  const settings = await prisma.systemSettings.findUnique({
    where: { key: "singleton" },
  });

  if (settings?.doc_require_remarks_on_change !== false && !remarks?.trim()) {
    const error = new Error("Please provide a reason for this change.");
    error.statusCode = 400;
    throw error;
  }
};

// Initialize checklist
export const initializeClaimChecklist = async (req, res, next) => {
  try {
    const result = await checklistService.initializeChecklist(
      req.params.claimId,
      {
        id: req.user.id,
        email: req.user.email,
        role: req.user.role,
        ip: req.ip,
        userAgent: req.get("user-agent"),
      },
    );

    res.status(200).json({
      success: true,
      ...result,
    });
  } catch (error) {
    next(error);
  }
};

// Get checklist
export const getClaimChecklist = async (req, res, next) => {
  try {
    const result = await checklistService.getChecklist(req.params.claimId);

    res.status(200).json({
      success: true,
      data: result,
    });
  } catch (error) {
    next(error);
  }
};

// Edit document metadata (management only)
export const updateChecklistDocument = async (req, res, next) => {
  try {
    requireManager(req);
    const { claimId, documentId } = req.params;
    const { document_name, description, remarks } = req.body;

    await requireReason(remarks);

    if (
      document_name !== undefined &&
      (typeof document_name !== "string" || !document_name.trim())
    ) {
      return res.status(400).json({
        success: false,
        message: "Document name cannot be empty.",
      });
    }

    const result = await prisma.$transaction(async (tx) => {
      const document = await tx.claimChecklistDocument.findFirst({
        where: {
          id: documentId,
          claim_id: claimId,
          is_deleted: false,
          claim: { is_deleted: false },
        },
      });

      if (!document) {
        const error = new Error("Checklist document not found.");
        error.statusCode = 404;
        throw error;
      }

      const updated = await tx.claimChecklistDocument.update({
        where: { id: documentId },
        data: {
          ...(document_name !== undefined && {
            document_name: document_name.trim(),
          }),
          ...(description !== undefined && {
            description: description?.trim() || null,
          }),
          remarks: remarks.trim(),
        },
      });

      await tx.claimChecklistAuditLog.create({
        data: {
          claim_id: claimId,
          checklist_document_id: documentId,
          action: "DOCUMENT_UPDATED",
          ...getAuditInfo(req),
          old_values: {
            document_name: document.document_name,
            description: document.description,
            remarks: document.remarks,
          },
          new_values: {
            document_name: updated.document_name,
            description: updated.description,
            remarks: updated.remarks,
          },
          remarks: remarks.trim(),
        },
      });

      return updated;
    });

    res.json({
      success: true,
      message: "Checklist document updated successfully.",
      data: result,
    });
  } catch (error) {
    next(error);
  }
};

// Soft delete document and its current file (management only)
export const deleteChecklistDocument = async (req, res, next) => {
  try {
    requireManager(req);
    const { claimId, documentId } = req.params;
    const { remarks } = req.body;

    await requireReason(remarks);

    const result = await prisma.$transaction(async (tx) => {
      const document = await tx.claimChecklistDocument.findFirst({
        where: {
          id: documentId,
          claim_id: claimId,
          is_deleted: false,
          claim: { is_deleted: false },
        },
        include: {
          versions: {
            where: { is_deleted: false },
          },
        },
      });

      if (!document) {
        const error = new Error("Checklist document not found.");
        error.statusCode = 404;
        throw error;
      }

      const now = new Date();

      await tx.claimChecklistDocument.update({
        where: { id: documentId },
        data: {
          is_deleted: true,
          deleted_at: now,
          deleted_by_id: req.user.id,
        },
      });

      await tx.claimChecklistDocumentVersion.updateMany({
        where: {
          checklist_document_id: documentId,
          is_deleted: false,
        },
        data: {
          is_deleted: true,
          deleted_at: now,
          deleted_by_id: req.user.id,
          is_current: false,
        },
      });

      await tx.claimChecklistAuditLog.create({
        data: {
          claim_id: claimId,
          checklist_document_id: documentId,
          action: "DOCUMENT_DELETED",
          ...getAuditInfo(req),
          old_values: {
            document_name: document.document_name,
            status: document.status,
            versions: document.versions.map((v) => ({
              version_number: v.version_number,
              filename: v.original_filename,
            })),
          },
          new_values: {
            is_deleted: true,
          },
          remarks: remarks.trim(),
        },
      });

      return { id: documentId, is_deleted: true };
    });

    res.json({
      success: true,
      message: "Checklist document deleted successfully.",
      data: result,
    });
  } catch (error) {
    next(error);
  }
};

// Mark conditional document Not Applicable
export const markDocumentNotApplicable = async (req, res, next) => {
  try {
    const { claimId, documentId } = req.params;

    const result = await prisma.$transaction(async (tx) => {
      const document = await tx.claimChecklistDocument.findFirst({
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
        const error = new Error("Checklist document not found.");
        error.statusCode = 404;
        throw error;
      }

      if (!document.is_conditional) {
        const error = new Error(
          "Only conditional documents can be marked Not Applicable.",
        );
        error.statusCode = 400;
        throw error;
      }

      if (document.versions.length) {
        const error = new Error("This document already has an uploaded file.");
        error.statusCode = 400;
        throw error;
      }

      const updated = await tx.claimChecklistDocument.update({
        where: { id: documentId },
        data: {
          status: "Not_Applicable",
          remarks: req.body.remarks || null,
        },
      });

      await tx.claimChecklistAuditLog.create({
        data: {
          claim_id: claimId,
          checklist_document_id: documentId,
          action: "MARKED_NOT_APPLICABLE",
          ...getAuditInfo(req),
          old_values: { status: document.status },
          new_values: { status: "Not_Applicable" },
          remarks: req.body.remarks || null,
        },
      });

      return updated;
    });

    res.json({
      success: true,
      message: "Document marked Not Applicable.",
      data: result,
    });
  } catch (error) {
    next(error);
  }
};

// Mark conditional document applicable
export const markDocumentApplicable = async (req, res, next) => {
  try {
    const { claimId, documentId } = req.params;

    const result = await prisma.$transaction(async (tx) => {
      const document = await tx.claimChecklistDocument.findFirst({
        where: {
          id: documentId,
          claim_id: claimId,
          is_deleted: false,
          claim: { is_deleted: false },
        },
      });

      if (!document) {
        const error = new Error("Checklist document not found.");
        error.statusCode = 404;
        throw error;
      }

      if (!document.is_conditional) {
        const error = new Error("This document is not conditional.");
        error.statusCode = 400;
        throw error;
      }

      const updated = await tx.claimChecklistDocument.update({
        where: { id: documentId },
        data: {
          status: "Pending",
          remarks: req.body.remarks || null,
        },
      });

      await tx.claimChecklistAuditLog.create({
        data: {
          claim_id: claimId,
          checklist_document_id: documentId,
          action: "MARKED_APPLICABLE",
          ...getAuditInfo(req),
          old_values: { status: document.status },
          new_values: { status: "Pending" },
          remarks: req.body.remarks || null,
        },
      });

      return updated;
    });

    res.json({
      success: true,
      message: "Document marked applicable and returned to Pending.",
      data: result,
    });
  } catch (error) {
    next(error);
  }
};

// Mark document as received without requiring a file
export const updateDocumentReceivedStatus = async (req, res, next) => {
  try {
    const { claimId, documentId } = req.params;
    const received = req.body.received;

    const allowedRoles = [...MANAGE_ROLES, "secretary", "claim_adjuster"];

    if (!allowedRoles.includes(req.user.role)) {
      return res.status(403).json({
        success: false,
        message: "You are not authorized to update document status.",
      });
    }

    if (typeof received !== "boolean") {
      return res.status(400).json({
        success: false,
        message: "Received must be true or false.",
      });
    }

    const result = await prisma.$transaction(async (tx) => {
      const document = await tx.claimChecklistDocument.findFirst({
        where: {
          id: documentId,
          claim_id: claimId,
          is_deleted: false,
          claim: { is_deleted: false },
        },
      });

      if (!document) {
        const error = new Error("Checklist document not found.");
        error.statusCode = 404;
        throw error;
      }

      if (document.status === "Not_Applicable") {
        const error = new Error(
          "Mark this document applicable before changing its received status.",
        );
        error.statusCode = 400;
        throw error;
      }

      const updated = await tx.claimChecklistDocument.update({
        where: { id: documentId },
        data: {
          status: received ? "Received" : "Pending",
          received_at: received ? new Date() : null,
          received_by_id: received ? req.user.id : null,
          received_by_name: received ? req.user.email : null,
          received_by_role: received ? req.user.role : null,
        },
      });

      await tx.claimChecklistAuditLog.create({
        data: {
          claim_id: claimId,
          checklist_document_id: documentId,
          action: received ? "DOCUMENT_RECEIVED" : "DOCUMENT_UPDATED",
          ...getAuditInfo(req),
          old_values: { status: document.status },
          new_values: { status: updated.status },
          remarks: req.body.remarks || null,
        },
      });

      return updated;
    });

    res.json({
      success: true,
      message: received
        ? "Document marked as received."
        : "Document returned to pending.",
      data: result,
    });
  } catch (error) {
    next(error);
  }
};
