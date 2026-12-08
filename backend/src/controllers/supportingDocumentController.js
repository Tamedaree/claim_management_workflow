import fs from "fs";
import path from "path";
import prisma from "../config/db.js";
import ApiError from "../utils/ApiError.js";

const uploadDir = path.join(process.cwd(), "uploads", "supporting documents");

const getDocument = async (claimId, documentId) => {
  const document = await prisma.supportingDocument.findFirst({
    where: { id: documentId, claimId },
  });

  if (!document) throw new ApiError(404, "Document not found");
  return document;
};

export const getSupportingDocuments = async (req, res, next) => {
  try {
    const documents = await prisma.supportingDocument.findMany({
      where: { claimId: req.params.id },
      orderBy: { createdAt: "desc" },
    });

    res.json({ success: true, data: documents });
  } catch (error) {
    next(error);
  }
};

export const uploadSupportingDocuments = async (req, res, next) => {
  try {
    const claim = await prisma.claim.findUnique({
      where: { id: req.params.id },
      select: { id: true },
    });

    if (!claim) throw new ApiError(404, "Claim not found");

    const documents = await Promise.all(
      (req.files || []).map((file) =>
        prisma.supportingDocument.create({
          data: {
            claimId: claim.id,
            name: file.originalname,
            originalName: file.originalname,
            url: file.filename,
            storedName: file.filename,
            mimeType: file.mimetype,
            size: file.size,
            uploadedById: req.user.id,
            uploadedBy: req.user.email,
          },
        }),
      ),
    );

    res.status(201).json({
      success: true,
      message: "Documents uploaded successfully",
      data: documents,
    });
  } catch (error) {
    next(error);
  }
};

export const renameSupportingDocument = async (req, res, next) => {
  try {
    const document = await getDocument(req.params.id, req.params.documentId);

    const updated = await prisma.supportingDocument.update({
      where: { id: document.id },
      data: { name: req.body.name },
    });

    res.json({ success: true, data: updated });
  } catch (error) {
    next(error);
  }
};

export const deleteSupportingDocument = async (req, res, next) => {
  try {
    const document = await getDocument(req.params.id, req.params.documentId);

    await prisma.supportingDocument.delete({
      where: { id: document.id },
    });

    const filePath = path.join(uploadDir, path.basename(document.storedName));

    if (fs.existsSync(filePath)) {
      fs.unlinkSync(filePath);
    }

    res.json({ success: true, message: "Document deleted successfully" });
  } catch (error) {
    next(error);
  }
};

export const viewSupportingDocument = async (req, res, next) => {
  try {
    const document = await getDocument(req.params.id, req.params.documentId);
    const filePath = path.join(uploadDir, path.basename(document.storedName));

    if (!fs.existsSync(filePath)) {
      throw new ApiError(404, "File not found");
    }

    res.sendFile(filePath);
  } catch (error) {
    next(error);
  }
};

export const downloadSupportingDocument = async (req, res, next) => {
  try {
    const document = await getDocument(req.params.id, req.params.documentId);
    const filePath = path.join(uploadDir, path.basename(document.storedName));

    if (!fs.existsSync(filePath)) {
      throw new ApiError(404, "File not found");
    }

    res.download(filePath, document.name);
  } catch (error) {
    next(error);
  }
};
