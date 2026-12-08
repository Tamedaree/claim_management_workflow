import express from "express";
import multer from "multer";
import path from "path";
import fs from "fs";
import prisma from "../config/db.js";

const router = express.Router();

const uploadDir = path.join(process.cwd(), "uploads", "supporting documents");

fs.mkdirSync(uploadDir, { recursive: true });

const mimeTypes = {
  pdf: ["application/pdf"],
  doc: ["application/msword", "application/octet-stream"],
  docx: [
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "application/octet-stream",
  ],
  xls: ["application/vnd.ms-excel", "application/octet-stream"],
  xlsx: [
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "application/octet-stream",
  ],
  jpg: ["image/jpeg"],
  jpeg: ["image/jpeg"],
  png: ["image/png"],
  txt: ["text/plain", "application/octet-stream"],
};

const uploadDocuments = async (req, res, next) => {
  try {
    const settings = await prisma.systemSettings.findUnique({
      where: { key: "singleton" },
    });

    const enabled = settings?.doc_upload_enabled ?? true;

    if (!enabled) {
      return res.status(403).json({
        success: false,
        message:
          "Document uploads are currently disabled by the administrator.",
      });
    }

    const maxSizeMB = settings?.doc_max_upload_mb ?? 10;
    const maxFiles = settings?.doc_max_files_per_submission ?? 10;
    const allowedTypes = (
      settings?.doc_allowed_types ?? [
        "pdf",
        "jpg",
        "jpeg",
        "png",
        "docx",
        "xlsx",
      ]
    ).map((type) => type.toLowerCase().replace(/^\./, ""));

    const storage = multer.diskStorage({
      destination: (req, file, cb) => {
        cb(null, uploadDir);
      },
      filename: (req, file, cb) => {
        const ext = path.extname(file.originalname).toLowerCase();
        const filename = `${Date.now()}-${Math.round(Math.random() * 1e9)}${ext}`;

        cb(null, filename);
      },
    });

    const uploader = multer({
      storage,
      limits: {
        fileSize: maxSizeMB * 1024 * 1024,
        files: maxFiles,
      },
      fileFilter: (req, file, cb) => {
        const ext = path
          .extname(file.originalname)
          .toLowerCase()
          .replace(".", "");

        const validMimeTypes = mimeTypes[ext] || [];

        if (
          !allowedTypes.includes(ext) ||
          !validMimeTypes.includes(file.mimetype)
        ) {
          return cb(
            new Error(
              `File type .${ext} is not allowed. Allowed types: ${allowedTypes.join(", ")}`,
            ),
          );
        }

        cb(null, true);
      },
    }).array("files", maxFiles);

    uploader(req, res, (error) => {
      if (error) {
        return res.status(400).json({
          success: false,
          message:
            error.code === "LIMIT_FILE_SIZE"
              ? `File exceeds the maximum size of ${maxSizeMB} MB.`
              : error.code === "LIMIT_FILE_COUNT"
                ? `You can upload a maximum of ${maxFiles} files at once.`
                : error.message,
        });
      }

      const uploadedFiles = (req.files || []).map((file) => ({
        name: file.originalname,
        url: `/uploads/supporting%20documents/${file.filename}`,
      }));

      return res.status(201).json({
        success: true,
        message: "Documents uploaded successfully.",
        files: uploadedFiles,
      });
    });
  } catch (error) {
    next(error);
  }
};

router.post("/", uploadDocuments);

export default router;
