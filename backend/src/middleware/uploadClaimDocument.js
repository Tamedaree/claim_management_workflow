import multer from "multer";
import path from "path";
import prisma from "../config/db.js";

export default async function uploadClaimDocument(req, res, next) {
  try {
    const settings = await prisma.systemSettings.findUnique({
      where: { key: "singleton" },
    });

    const maxSize = (settings?.doc_max_upload_mb || 10) * 1024 * 1024;
    const allowedTypes = (
      settings?.doc_allowed_types || ["pdf", "jpg", "jpeg", "png"]
    ).map((type) => type.toLowerCase().replace(".", ""));

    const upload = multer({
      storage: multer.memoryStorage(),
      limits: { fileSize: maxSize },
    }).single("file");

    upload(req, res, (error) => {
      if (error) {
        return res.status(error.code === "LIMIT_FILE_SIZE" ? 413 : 400).json({
          success: false,
          message:
            error.code === "LIMIT_FILE_SIZE"
              ? `Maximum file size is ${settings?.doc_max_upload_mb || 10} MB.`
              : error.message,
        });
      }

      if (!req.file) {
        return res.status(400).json({
          success: false,
          message: "Please select a document.",
        });
      }

      const extension = path
        .extname(req.file.originalname)
        .toLowerCase()
        .replace(".", "");

      if (!allowedTypes.includes(extension)) {
        return res.status(400).json({
          success: false,
          message: `File type .${extension} is not allowed.`,
        });
      }

      req.documentExtension = extension;
      next();
    });
  } catch (error) {
    next(error);
  }
}
