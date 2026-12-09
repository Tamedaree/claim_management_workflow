import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import api from "@/api/api";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  ArrowLeft,
  FileText,
  Upload,
  Download,
  CheckCircle,
  Pencil,
  Trash2,
  X,
  Save,
} from "lucide-react";

const MANAGE_ROLES = [
  "admin",
  "claim_manager",
  "gio_claim_manager",
  "director",
  "senior_director",
  "chief_of_gio",
  "ceo",
];

const UPLOAD_ROLES = [...MANAGE_ROLES, "secretary", "claim_adjuster"];

export default function ClaimDocumentChecklist() {
  const { id } = useParams();
  const navigate = useNavigate();

  const [claim, setClaim] = useState(null);
  const [documents, setDocuments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState(null);
  const [files, setFiles] = useState({});
  const [remarks, setRemarks] = useState({});
  const [message, setMessage] = useState("");
  const [editingId, setEditingId] = useState(null);

  const [editForm, setEditForm] = useState({
    document_name: "",
    description: "",
    remarks: "",
  });

  // User permissions
  const user = JSON.parse(localStorage.getItem("user") || "null");
  const role = user?.role?.toLowerCase();

  const canManage = MANAGE_ROLES.includes(role);
  const canUpload = UPLOAD_ROLES.includes(role);

  // Load checklist
  const loadChecklist = async () => {
    try {
      const res = await api.get(`/claim-document-checklists/${id}`);
      const data = res.data.data;

      setClaim(data.claim);
      setDocuments(data.documents || []);
    } catch (error) {
      setMessage(error.response?.data?.message || "Unable to load checklist.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    let cancelled = false;

    const fetchChecklist = async () => {
      try {
        const res = await api.get(`/claim-document-checklists/${id}`);

        if (!cancelled) {
          const data = res.data.data;
          setClaim(data.claim);
          setDocuments(data.documents || []);
        }
      } catch (error) {
        if (!cancelled) {
          setMessage(
            error.response?.data?.message || "Unable to load checklist.",
          );
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    fetchChecklist();

    return () => {
      cancelled = true;
    };
  }, [id]);

  // Mark document received or pending without uploading a file
  const updateReceivedStatus = async (doc, checked) => {
    setBusyId(doc.id);
    setMessage("");

    try {
      await api.patch(`/claim-document-checklists/${id}/${doc.id}/received`, {
        received: checked,
        remarks: remarks[doc.id] || "",
      });

      setMessage(
        checked
          ? "Document marked as received."
          : "Document returned to pending.",
      );

      await loadChecklist();
    } catch (error) {
      setMessage(
        error.response?.data?.message || "Unable to update document status.",
      );
    } finally {
      setBusyId(null);
    }
  };

  // Upload or replace document
  const uploadDocument = async (doc) => {
    const file = files[doc.id];

    if (!file) {
      setMessage("Please select a file first.");
      return;
    }

    const formData = new FormData();
    formData.append("file", file);
    formData.append("remarks", remarks[doc.id] || "");

    setBusyId(doc.id);
    setMessage("");

    try {
      await api.post(
        `/claim-document-checklists/${id}/${doc.id}/upload`,
        formData,
      );

      setFiles((prev) => ({ ...prev, [doc.id]: null }));
      setMessage("Document uploaded successfully.");

      await loadChecklist();
    } catch (error) {
      setMessage(error.response?.data?.message || "Document upload failed.");
    } finally {
      setBusyId(null);
    }
  };

  // Conditional document applicability
  const updateApplicability = async (doc, action) => {
    setBusyId(doc.id);
    setMessage("");

    try {
      await api.patch(`/claim-document-checklists/${id}/${doc.id}/${action}`, {
        remarks: remarks[doc.id] || "",
      });

      setMessage("Checklist updated successfully.");
      await loadChecklist();
    } catch (error) {
      setMessage(
        error.response?.data?.message || "Unable to update checklist.",
      );
    } finally {
      setBusyId(null);
    }
  };

  // Download uploaded document
  const downloadDocument = async (doc, version) => {
    try {
      const response = await api.get(
        `/claim-document-checklists/${id}/${doc.id}/files/${version.id}`,
        { responseType: "blob" },
      );

      const url = window.URL.createObjectURL(response.data);
      const link = document.createElement("a");

      link.href = url;
      link.download = version.original_filename || "document";
      link.click();

      window.setTimeout(() => window.URL.revokeObjectURL(url), 1000);
    } catch {
      setMessage("Unable to download document.");
    }
  };

  // Edit document
  const startEditing = (doc) => {
    setEditingId(doc.id);

    setEditForm({
      document_name: doc.document_name || "",
      description: doc.description || "",
      remarks: "",
    });
  };

  const saveEdit = async (doc) => {
    if (!editForm.remarks.trim()) {
      setMessage("Please provide a reason for editing this document.");
      return;
    }

    setBusyId(doc.id);
    setMessage("");

    try {
      await api.patch(`/claim-document-checklists/${id}/${doc.id}`, editForm);

      setEditingId(null);
      setMessage("Document details updated successfully.");

      await loadChecklist();
    } catch (error) {
      setMessage(error.response?.data?.message || "Unable to update document.");
    } finally {
      setBusyId(null);
    }
  };

  // Delete document
  const deleteDocument = async (doc) => {
    const reason = window.prompt(
      `Enter the reason for deleting "${doc.document_name}":`,
    );

    if (!reason?.trim()) return;

    if (
      !window.confirm(
        "Are you sure you want to delete this checklist document? This action will be recorded in the audit history.",
      )
    ) {
      return;
    }

    setBusyId(doc.id);
    setMessage("");

    try {
      await api.delete(`/claim-document-checklists/${id}/${doc.id}`, {
        data: { remarks: reason.trim() },
      });

      setMessage("Document deleted successfully.");
      await loadChecklist();
    } catch (error) {
      setMessage(error.response?.data?.message || "Unable to delete document.");
    } finally {
      setBusyId(null);
    }
  };

  const received = documents.filter((d) => d.status === "Received").length;

  const notApplicable = documents.filter(
    (d) => d.status === "Not_Applicable",
  ).length;

  const pending = documents.length - received - notApplicable;

  if (loading) {
    return <div className="p-8 text-center">Loading checklist...</div>;
  }

  return (
    <div className="max-w-5xl space-y-5">
      <Button variant="outline" onClick={() => navigate("/search")}>
        <ArrowLeft className="w-4 h-4 mr-2" />
        Back to Claim Search
      </Button>

      <div>
        <h1 className="text-2xl font-bold">Claim Document Checklist</h1>

        <p className="text-sm text-muted-foreground mt-1">
          {claim?.claim_reference} · {claim?.claimant_name} ·{" "}
          {claim?.insurance_type}
        </p>
      </div>

      {/* Checklist summary */}
      <Card>
        <CardContent className="p-4 flex flex-wrap gap-4 text-sm">
          <span>
            Total: <strong>{documents.length}</strong>
          </span>

          <span className="text-green-700">
            Received: <strong>{received}</strong>
          </span>

          <span className="text-amber-700">
            Not applicable: <strong>{notApplicable}</strong>
          </span>

          <span className="text-red-600">
            Pending: <strong>{pending}</strong>
          </span>
        </CardContent>
      </Card>

      {message && (
        <p className="text-sm text-red-600 bg-red-50 rounded-md p-3">
          {message}
        </p>
      )}

      {/* Documents */}
      <div className="space-y-3">
        {documents.map((doc, index) => {
          const currentVersion =
            doc.versions?.find((v) => v.is_current) || doc.versions?.[0];

          return (
            <Card key={doc.id}>
              <CardContent className="p-4 space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex gap-3 min-w-0">
                    <span className="font-semibold text-muted-foreground">
                      {index + 1}.
                    </span>

                    <div className="min-w-0 flex-1">
                      {editingId === doc.id ? (
                        <div className="space-y-2">
                          <input
                            value={editForm.document_name}
                            onChange={(e) =>
                              setEditForm((prev) => ({
                                ...prev,
                                document_name: e.target.value,
                              }))
                            }
                            className="w-full border rounded-md px-3 py-2 text-sm"
                            placeholder="Document name"
                          />

                          <textarea
                            value={editForm.description}
                            onChange={(e) =>
                              setEditForm((prev) => ({
                                ...prev,
                                description: e.target.value,
                              }))
                            }
                            className="w-full border rounded-md px-3 py-2 text-sm"
                            placeholder="Description"
                          />

                          <input
                            value={editForm.remarks}
                            onChange={(e) =>
                              setEditForm((prev) => ({
                                ...prev,
                                remarks: e.target.value,
                              }))
                            }
                            className="w-full border rounded-md px-3 py-2 text-sm"
                            placeholder="Reason for editing"
                          />

                          <div className="flex gap-2">
                            <Button
                              size="sm"
                              disabled={busyId === doc.id}
                              onClick={() => saveEdit(doc)}
                            >
                              <Save className="w-4 h-4 mr-1" />
                              Save
                            </Button>

                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => setEditingId(null)}
                            >
                              <X className="w-4 h-4 mr-1" />
                              Cancel
                            </Button>
                          </div>
                        </div>
                      ) : (
                        <>
                          <p className="font-medium">{doc.document_name}</p>

                          {doc.description && (
                            <p className="text-xs text-muted-foreground mt-1">
                              {doc.description}
                            </p>
                          )}

                          {doc.condition_note && (
                            <p className="text-xs text-muted-foreground mt-1">
                              {doc.condition_note}
                            </p>
                          )}

                          <div className="flex gap-2 mt-2 flex-wrap">
                            <Badge
                              variant={
                                doc.status === "Received"
                                  ? "default"
                                  : doc.status === "Not_Applicable"
                                    ? "secondary"
                                    : "outline"
                              }
                            >
                              {doc.status?.replace(/_/g, " ") || "Pending"}
                            </Badge>

                            {doc.is_conditional && (
                              <Badge variant="outline">Conditional</Badge>
                            )}

                            {doc.is_required && (
                              <Badge variant="outline">Required</Badge>
                            )}
                          </div>

                          {/* RECEIVED CHECKBOX - ALWAYS VISIBLE OUTSIDE EDIT MODE */}
                          {canUpload && doc.status !== "Not_Applicable" && (
                            <label className="flex items-center gap-2 mt-3 cursor-pointer w-fit">
                              <input
                                type="checkbox"
                                checked={doc.status === "Received"}
                                disabled={busyId === doc.id}
                                onChange={(e) =>
                                  updateReceivedStatus(doc, e.target.checked)
                                }
                                className="h-4 w-4 accent-green-600 cursor-pointer"
                              />

                              <span className="text-sm font-medium">
                                Document received
                              </span>
                            </label>
                          )}
                        </>
                      )}
                    </div>
                  </div>

                  {/* Management actions */}
                  {canManage && editingId !== doc.id && (
                    <div className="flex gap-1 shrink-0">
                      <Button
                        size="icon"
                        variant="outline"
                        title="Edit document"
                        onClick={() => startEditing(doc)}
                      >
                        <Pencil className="w-4 h-4" />
                      </Button>

                      <Button
                        size="icon"
                        variant="destructive"
                        title="Delete document"
                        disabled={busyId === doc.id}
                        onClick={() => deleteDocument(doc)}
                      >
                        <Trash2 className="w-4 h-4" />
                      </Button>
                    </div>
                  )}
                </div>

                {/* Uploaded file */}
                {currentVersion && (
                  <div className="flex items-center justify-between bg-muted/40 rounded-md p-3 gap-2">
                    <div className="flex items-center gap-2 text-sm min-w-0">
                      <FileText className="w-4 h-4 shrink-0" />

                      <span className="truncate">
                        {currentVersion.original_filename}
                      </span>
                    </div>

                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => downloadDocument(doc, currentVersion)}
                    >
                      <Download className="w-4 h-4 mr-1" />
                      Download
                    </Button>
                  </div>
                )}

                {/* Optional upload */}
                {canUpload &&
                  doc.status !== "Not_Applicable" &&
                  (!currentVersion || canManage) && (
                    <div className="space-y-2">
                      <p className="text-xs text-muted-foreground">
                        Scanned document upload is optional.
                      </p>

                      <input
                        type="file"
                        className="block w-full text-sm"
                        onChange={(e) =>
                          setFiles((prev) => ({
                            ...prev,
                            [doc.id]: e.target.files?.[0] || null,
                          }))
                        }
                      />

                      <input
                        type="text"
                        placeholder={
                          currentVersion
                            ? "Reason for replacing document"
                            : "Remarks (optional)"
                        }
                        value={remarks[doc.id] || ""}
                        onChange={(e) =>
                          setRemarks((prev) => ({
                            ...prev,
                            [doc.id]: e.target.value,
                          }))
                        }
                        className="w-full border rounded-md px-3 py-2 text-sm"
                      />

                      <Button
                        size="sm"
                        disabled={busyId === doc.id || !files[doc.id]}
                        onClick={() => uploadDocument(doc)}
                      >
                        <Upload className="w-4 h-4 mr-2" />

                        {busyId === doc.id
                          ? "Uploading..."
                          : currentVersion
                            ? "Replace Document"
                            : "Upload Document"}
                      </Button>
                    </div>
                  )}

                {/* Conditional document actions */}
                {doc.is_conditional && (
                  <div>
                    {doc.status === "Not_Applicable" ? (
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={busyId === doc.id}
                        onClick={() => updateApplicability(doc, "applicable")}
                      >
                        Mark Applicable
                      </Button>
                    ) : (
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={busyId === doc.id || !!currentVersion}
                        onClick={() =>
                          updateApplicability(doc, "not-applicable")
                        }
                      >
                        <CheckCircle className="w-4 h-4 mr-2" />
                        Mark Not Applicable
                      </Button>
                    )}
                  </div>
                )}
              </CardContent>
            </Card>
          );
        })}
      </div>
    </div>
  );
}
