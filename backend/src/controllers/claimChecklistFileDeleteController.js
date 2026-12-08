import prisma from "../config/db.js";

const MANAGE_ROLES = [
  "admin",
  "claim_manager",
  "gio_claim_manager",
  "director",
  "senior_director",
  "chief_of_gio",
  "ceo",
];

export const deleteChecklistFile = async (req, res, next) => {
  try {
    const { claimId, documentId, versionId } = req.params;
    const { remarks } = req.body;
    const role = req.user.role;

    if (!MANAGE_ROLES.includes(role)) {
      return res.status(403).json({
        success: false,
        message: "You are not authorized to delete uploaded files.",
      });
    }

    if (!remarks?.trim()) {
      return res.status(400).json({
        success: false,
        message: "Please provide a reason for deleting this uploaded file.",
      });
    }

    const settings = await prisma.systemSettings.findUnique({
      where: { key: "singleton" },
    });

    if (settings?.doc_allow_delete === false) {
      return res.status(403).json({
        success: false,
        message: "Document deletion is disabled in system settings.",
      });
    }

    const document = await prisma.claimChecklistDocument.findFirst({
      where: {
        id: documentId,
        claim_id: claimId,
        is_deleted: false,
        claim: { is_deleted: false },
      },
    });

    if (!document) {
      return res.status(404).json({
        success: false,
        message: "Checklist document not found.",
      });
    }

    const file = await prisma.claimChecklistDocumentVersion.findFirst({
      where: {
        id: versionId,
        checklist_document_id: documentId,
        is_deleted: false,
      },
    });

    if (!file) {
      return res.status(404).json({
        success: false,
        message: "Uploaded file not found or already deleted.",
      });
    }

    const result = await prisma.$transaction(async (tx) => {
      // Remove the current designation from all versions.
      await tx.claimChecklistDocumentVersion.updateMany({
        where: {
          checklist_document_id: documentId,
          is_current: true,
        },
        data: { is_current: false },
      });

      // Soft-delete only the selected uploaded file.
      await tx.claimChecklistDocumentVersion.update({
        where: { id: versionId },
        data: {
          is_deleted: true,
          is_current: false,
          deleted_at: new Date(),
          deleted_by_id: req.user.id,
        },
      });

      // Find the latest remaining valid version.
      const nextCurrent = await tx.claimChecklistDocumentVersion.findFirst({
        where: {
          checklist_document_id: documentId,
          is_deleted: false,
        },
        orderBy: { version_number: "desc" },
      });

      // Make that version current, if one remains.
      if (nextCurrent) {
        await tx.claimChecklistDocumentVersion.update({
          where: { id: nextCurrent.id },
          data: { is_current: true },
        });
      }

      // Preserve the checklist document and its Received status.
      await tx.claimChecklistAuditLog.create({
        data: {
          claim_id: claimId,
          checklist_document_id: documentId,
          action: "FILE_DELETED",
          actor_id: req.user.id,
          actor_name: req.user.email,
          actor_role: role,
          old_values: {
            version_id: file.id,
            version_number: file.version_number,
            filename: file.original_filename,
            was_current: file.is_current,
          },
          new_values: {
            deleted: true,
            current_version_id: nextCurrent?.id || null,
            current_version_number: nextCurrent?.version_number || null,
          },
          remarks: remarks.trim(),
          ip_address: req.ip,
          user_agent: req.get("user-agent"),
        },
      });

      return nextCurrent;
    });

    return res.status(200).json({
      success: true,
      message: "Uploaded file deleted successfully.",
      data: {
        deleted_version_id: versionId,
        current_file: result
          ? {
              id: result.id,
              version_number: result.version_number,
              original_filename: result.original_filename,
            }
          : null,
      },
    });
  } catch (error) {
    next(error);
  }
};
