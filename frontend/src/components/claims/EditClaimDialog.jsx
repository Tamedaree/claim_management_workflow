import { useState } from "react";
import api from "@/api/api";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useToast } from "@/components/ui/use-toast";
import {
  INSURANCE_TYPES,
  GIO_CASE_REASONS,
  toEnumKey,
  GIO_FORWARDING_OFFICE_TYPES,
  CLAIM_DIVISION_FORWARDING_OFFICE_TYPES,
  officeListForType,
} from "@/lib/roleConfig";
import {
  isValidPolicyNumber,
  isValidPlateNumber,
  parseClaimAmount,
} from "@/lib/fieldValidation";

/**
 * Converts database boolean/string values into Yes/No form values.
 */
const yesNo = (value) => (value === true || value === "yes" ? "yes" : "no");

/**
 * Converts optional database values into input strings.
 */
const inputValue = (value) =>
  value !== null && value !== undefined ? String(value) : "";

/**
 * Reusable Yes/No selector.
 */
function YesNoSelect({ value, onChange }) {
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger className="w-28">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="no">No</SelectItem>
        <SelectItem value="yes">Yes</SelectItem>
      </SelectContent>
    </Select>
  );
}

/**
 * Reusable field wrapper.
 */
function FormField({ label, children, className = "" }) {
  return (
    <div className={`space-y-1.5 ${className}`}>
      <Label className="text-xs font-medium">{label}</Label>
      {children}
    </div>
  );
}

/**
 * @typedef {Object} EditableClaim
 * @property {string} id
 * @property {string} [claim_reference]
 * @property {string} [policy_number]
 * @property {string} [claimant_name]
 * @property {string} [insurance_type]
 * @property {string} [plate_number]
 * @property {number | string} [claim_amount]
 * @property {string} [incident_date]
 * @property {string} [incident_description]
 * @property {string} [originating_office_type]
 * @property {string} [originating_office]
 * @property {string} [workflow_type]
 * @property {string} [priority]
 * @property {string} [remarks]
 * @property {string} [gio_case_reason]
 * @property {number | string | null} [final_approval_amount]
 * @property {Object} [registration_data]
 * @property {string} [registration_type]
 */

/**
 * @typedef {Object} ClaimEditForm
 * @property {string} claim_reference
 * @property {string} policy_number
 * @property {string} claimant_name
 * @property {string} insurance_type
 * @property {string} plate_number
 * @property {string} claim_amount
 * @property {string} incident_date
 * @property {string} incident_description
 * @property {string} originating_office_type
 * @property {string} originating_office
 * @property {string} priority
 * @property {string} remarks
 */

/**
 * Build the edit form using existing claim information.
 */
function buildFormFromClaim(claim) {
  const rd = claim.registration_data || {};
  const recovery = rd.third_party_recovery || {};
  const subrogation = rd.subrogation || {};
  const reinsurance = rd.reinsurance || {};

  return {
    claim_reference: claim.claim_reference || "",
    policy_number: claim.policy_number || "",
    claimant_name: claim.claimant_name || "",
    insurance_type: claim.insurance_type || "",
    plate_number: claim.plate_number || "",
    claim_amount: inputValue(claim.claim_amount),

    incident_date: claim.incident_date
      ? String(claim.incident_date).slice(0, 10)
      : "",

    incident_description: claim.incident_description || "",
    originating_office_type: claim.originating_office_type
      ? claim.originating_office_type.replace(/_/g, " ")
      : "",
    originating_office: claim.originating_office || "",
    priority: claim.priority || "Medium",
    remarks: claim.remarks || "",

    gio_case_reason: claim.gio_case_reason || "",
    final_approval_amount: inputValue(claim.final_approval_amount),

    // GIO special handling fields
    garage_name: claim.garage_name || "",

    is_recovery: yesNo(claim.is_recovery),
    is_subrogation: yesNo(claim.is_subrogation),
    is_reinsurance: yesNo(claim.is_reinsurance),
    is_rebid: yesNo(claim.is_rebid),
    has_independent_assessor: yesNo(claim.has_independent_assessor),

    // Third-party recovery
    third_party_name: recovery.third_party_name || "",
    third_party_plate_number: recovery.third_party_plate_number || "",
    recovery_amount: inputValue(recovery.recovery_amount),
    responsible_party_details: recovery.responsible_party_details || "",

    // Subrogation
    subrogation_against: subrogation.subrogation_against || "",
    responsible_party_contact: subrogation.responsible_party_contact || "",
    amount_to_recover: inputValue(subrogation.amount_to_recover),
    subrogation_description: subrogation.subrogation_description || "",

    // Reinsurance
    reinsurer_name: reinsurance.reinsurer_name || "",
    treaty_reference: reinsurance.treaty_reference || "",
    reinsurance_type: reinsurance.reinsurance_type || "Treaty",
    recoverable_amount: inputValue(reinsurance.recoverable_amount),

    // Rebid
    rebid_participating_garages: Array.isArray(
      claim.rebid_participating_garages,
    )
      ? claim.rebid_participating_garages.join(", ")
      : "",
    rebid_winner_garage: claim.rebid_winner_garage || "",

    // Independent assessor
    independent_assessor_name: claim.independent_assessor_name || "",
  };
}

/**
 * @param {{
 *   claim: EditableClaim,
 *   onOpenChange: (open: boolean) => void,
 *   onSaved?: () => void
 * }} props
 */
function EditClaimForm({ claim, onOpenChange, onSaved }) {
  const { toast } = useToast();

  const [form, setForm] = useState(() => buildFormFromClaim(claim));

  const [saving, setSaving] = useState(false);

  const isGio = claim.workflow_type === "GIO_Approval";

  const normalizedRegistrationType = String(claim.registration_type || "")
    .trim()
    .replace(/[\s-]+/g, "_")
    .toLowerCase();

  const isClaimApproval = normalizedRegistrationType === "claim_for_approval";

  const officeTypeOptions = isGio
    ? GIO_FORWARDING_OFFICE_TYPES || []
    : CLAIM_DIVISION_FORWARDING_OFFICE_TYPES || [];

  const officeList = officeListForType(form.originating_office_type);

  const handleChange = (field, value) => {
    setForm((f) => {
      const next = { ...f, [field]: value };

      if (field === "originating_office_type") {
        next.originating_office = "";
      }

      return next;
    });
  };

  /**
   * Validate required GIO special-handling fields.
   */
  const validateGioFields = () => {
    const requiredFields = [];

    if (form.is_recovery === "yes") {
      if (!form.third_party_name.trim()) {
        requiredFields.push("Third-party name is required.");
      }

      if (
        form.recovery_amount === "" ||
        Number(form.recovery_amount) < 0 ||
        !Number.isFinite(Number(form.recovery_amount))
      ) {
        requiredFields.push("Enter a valid recovery amount.");
      }
    }

    if (form.is_subrogation === "yes") {
      if (!form.subrogation_against.trim()) {
        requiredFields.push("Subrogation party is required.");
      }

      if (
        form.amount_to_recover === "" ||
        Number(form.amount_to_recover) < 0 ||
        !Number.isFinite(Number(form.amount_to_recover))
      ) {
        requiredFields.push("Enter a valid amount to recover.");
      }
    }

    if (form.is_reinsurance === "yes") {
      if (!form.reinsurer_name.trim()) {
        requiredFields.push("Reinsurer name is required.");
      }

      if (
        form.recoverable_amount === "" ||
        Number(form.recoverable_amount) < 0 ||
        !Number.isFinite(Number(form.recoverable_amount))
      ) {
        requiredFields.push("Enter a valid recoverable amount.");
      }
    }

    if (form.is_rebid === "yes" && !form.rebid_winner_garage.trim()) {
      requiredFields.push("Rebid winner garage is required.");
    }

    if (
      form.has_independent_assessor === "yes" &&
      !form.independent_assessor_name.trim()
    ) {
      requiredFields.push("Independent assessor name is required.");
    }

    return requiredFields;
  };

  const handleSave = async () => {
    if (
      !form.claim_reference.trim() ||
      !form.claimant_name.trim() ||
      !form.insurance_type ||
      (!isGio && (form.claim_amount === "" || form.claim_amount == null)) ||
      !form.incident_date
    ) {
      toast({
        title: "Missing fields",
        description: "Please fill in all required fields.",
        variant: "destructive",
      });
      return;
    }

    if (
      form.policy_number?.trim() &&
      !isValidPolicyNumber(form.policy_number)
    ) {
      toast({
        title: "Invalid policy number",
        description: "Policy may use letters, numbers, spaces, - / .",
        variant: "destructive",
      });
      return;
    }

    if (form.insurance_type === "Motor") {
      if (!form.plate_number.trim()) {
        toast({
          title: "Missing plate number",
          description: "Plate number is required for Motor.",
          variant: "destructive",
        });
        return;
      }

      if (!isValidPlateNumber(form.plate_number)) {
        toast({
          title: "Invalid plate number",
          description: "Plate may use letters, numbers, spaces, - / .",
          variant: "destructive",
        });
        return;
      }
    } else if (
      form.plate_number?.trim() &&
      !isValidPlateNumber(form.plate_number)
    ) {
      toast({
        title: "Invalid plate number",
        description: "Plate may use letters, numbers, spaces, - / .",
        variant: "destructive",
      });
      return;
    }

    // Validate claim amount when provided.
    let reservedAmount = null;

    if (form.claim_amount !== "" && form.claim_amount != null) {
      const amt = parseClaimAmount(form.claim_amount);

      if (!amt.ok) {
        toast({
          title: "Invalid claim amount",
          description:
            amt.reason === "positive"
              ? "Amount must be greater than 0"
              : amt.reason === "percent"
                ? "Percent cannot exceed 100"
                : "Enter a valid claim amount.",
          variant: "destructive",
        });
        return;
      }

      reservedAmount = amt.value;
    }

    if (!isGio && reservedAmount === null) {
      toast({
        title: "Invalid claim amount",
        description: "Claim amount is required.",
        variant: "destructive",
      });
      return;
    }

    // Validate final approval amount independently.
    let finalAmt = null;

    if (
      form.final_approval_amount !== "" &&
      form.final_approval_amount != null
    ) {
      const fa = parseClaimAmount(form.final_approval_amount);

      if (!fa.ok) {
        toast({
          title: "Invalid final approval amount",
          description: "Enter a valid final approved amount.",
          variant: "destructive",
        });
        return;
      }

      finalAmt = fa.value;
    }

    // Validate GIO special fields.
    if (isGio || isClaimApproval) {
      if (!form.gio_case_reason) {
        toast({
          title: "Missing case reason",
          description: "Please select a GIO case reason.",
          variant: "destructive",
        });
        return;
      }

      const errors = validateGioFields();

      if (errors.length > 0) {
        toast({
          title: "GIO information incomplete",
          description: errors.join(" "),
          variant: "destructive",
        });
        return;
      }
    }

    setSaving(true);

    try {
      const payload = {
        claim_reference: form.claim_reference,
        policy_number: form.policy_number || null,
        claimant_name: form.claimant_name,
        insurance_type: form.insurance_type,

        plate_number:
          form.insurance_type === "Motor" ? form.plate_number || null : null,

        incident_date: form.incident_date,
        incident_description: form.incident_description || null,

        originating_office_type: form.originating_office_type
          ? toEnumKey(form.originating_office_type)
          : null,

        originating_office: form.originating_office || null,

        priority: form.priority || "Medium",
        remarks: form.remarks || null,
      };

      if (reservedAmount !== null) {
        payload.claim_amount = reservedAmount;
      }

      if (isGio || isClaimApproval) {
        const yes = (value) => value === "yes";

        // Preserve all existing registration_data properties.
        const existingRegistrationData = claim.registration_data || {};

        payload.gio_case_reason = form.gio_case_reason || null;

        payload.final_approval_amount = finalAmt;

        // Claim-level fields.
        payload.garage_name = form.garage_name.trim() || null;

        payload.is_recovery = yes(form.is_recovery);
        payload.is_subrogation = yes(form.is_subrogation);
        payload.is_reinsurance = yes(form.is_reinsurance);
        payload.is_rebid = yes(form.is_rebid);

        payload.has_independent_assessor = yes(form.has_independent_assessor);

        // Rebid information.
        payload.rebid_participating_garages = yes(form.is_rebid)
          ? form.rebid_participating_garages
              .split(",")
              .map((garage) => garage.trim())
              .filter(Boolean)
          : [];

        payload.rebid_winner_garage = yes(form.is_rebid)
          ? form.rebid_winner_garage.trim() || null
          : null;

        // Independent assessor.
        payload.independent_assessor_name = yes(form.has_independent_assessor)
          ? form.independent_assessor_name.trim() || null
          : null;

        // Registration JSON information.
        payload.registration_data = {
          ...existingRegistrationData,

          third_party_recovery: yes(form.is_recovery)
            ? {
                ...(existingRegistrationData.third_party_recovery || {}),
                third_party_name: form.third_party_name.trim(),
                third_party_plate_number:
                  form.third_party_plate_number.trim() || null,
                recovery_amount: Number(form.recovery_amount) || 0,
                responsible_party_details:
                  form.responsible_party_details.trim() || null,
              }
            : null,

          subrogation: yes(form.is_subrogation)
            ? {
                ...(existingRegistrationData.subrogation || {}),
                subrogation_against: form.subrogation_against.trim(),
                responsible_party_contact:
                  form.responsible_party_contact.trim() || null,
                amount_to_recover: Number(form.amount_to_recover) || 0,
                subrogation_description:
                  form.subrogation_description.trim() || null,
              }
            : null,

          reinsurance: yes(form.is_reinsurance)
            ? {
                ...(existingRegistrationData.reinsurance || {}),
                reinsurer_name: form.reinsurer_name.trim(),
                treaty_reference: form.treaty_reference.trim() || null,
                reinsurance_type: form.reinsurance_type,
                recoverable_amount: Number(form.recoverable_amount) || 0,
              }
            : null,
        };
      }

      // Save Final Approved Amount for Claim Approval cases.
      if (isClaimApproval) {
        payload.final_approval_amount = finalAmt;
      }

      await api.put(`/claims/${claim.id}`, payload);

      toast({ title: "Claim updated" });

      onOpenChange(false);

      if (onSaved) onSaved();
    } catch (err) {
      toast({
        title: "Error",
        description: err.response?.data?.message || "Failed to update claim.",
        variant: "destructive",
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <DialogHeader>
        <DialogTitle>Edit Claim — {claim.claim_reference}</DialogTitle>
      </DialogHeader>

      <div className="space-y-5">
        {/* BASIC CLAIM INFORMATION */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <FormField label="Claim Reference *">
            <Input
              value={form.claim_reference}
              onChange={(e) => handleChange("claim_reference", e.target.value)}
            />
          </FormField>

          <FormField label="Policy Number">
            <Input
              value={form.policy_number}
              onChange={(e) => handleChange("policy_number", e.target.value)}
            />
          </FormField>

          <FormField label="Claimant Name *">
            <Input
              value={form.claimant_name}
              onChange={(e) => handleChange("claimant_name", e.target.value)}
            />
          </FormField>

          <FormField label="Insurance Type *">
            <Select
              value={form.insurance_type}
              onValueChange={(v) => handleChange("insurance_type", v)}
            >
              <SelectTrigger>
                <SelectValue placeholder="Select type" />
              </SelectTrigger>
              <SelectContent>
                {INSURANCE_TYPES.map((t) => (
                  <SelectItem key={t} value={t}>
                    {t}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </FormField>

          {form.insurance_type === "Motor" && (
            <FormField label="Plate Number *">
              <Input
                value={form.plate_number}
                onChange={(e) => handleChange("plate_number", e.target.value)}
                placeholder="e.g. AA-123456"
              />
            </FormField>
          )}

          <FormField
            label={
              isGio ? "Reserved Claim Amount (ETB)" : "Claim Amount (ETB) *"
            }
          >
            <Input
              type="number"
              min="0"
              step="0.01"
              value={form.claim_amount}
              onChange={(e) => handleChange("claim_amount", e.target.value)}
            />
          </FormField>

          <FormField label="Incident Date *">
            <Input
              type="date"
              value={form.incident_date}
              onChange={(e) => handleChange("incident_date", e.target.value)}
            />
          </FormField>

          <FormField label="Priority">
            <Select
              value={form.priority}
              onValueChange={(v) => handleChange("priority", v)}
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {["Low", "Medium", "High", "Urgent"].map((p) => (
                  <SelectItem key={p} value={p}>
                    {p}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </FormField>

          <FormField label="Originating Office Type">
            <Select
              value={form.originating_office_type}
              onValueChange={(v) => handleChange("originating_office_type", v)}
            >
              <SelectTrigger>
                <SelectValue placeholder="Select type" />
              </SelectTrigger>
              <SelectContent>
                {officeTypeOptions.map((t) => (
                  <SelectItem key={t} value={t}>
                    {t.replace(/_/g, " ")}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </FormField>

          <FormField label="Originating Office">
            {officeList.length > 0 ? (
              <Select
                value={form.originating_office}
                onValueChange={(v) => handleChange("originating_office", v)}
              >
                <SelectTrigger>
                  <SelectValue placeholder="Select office" />
                </SelectTrigger>
                <SelectContent>
                  {officeList.map((o) => (
                    <SelectItem key={o} value={o}>
                      {o}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            ) : (
              <Input
                value={form.originating_office}
                onChange={(e) =>
                  handleChange("originating_office", e.target.value)
                }
                placeholder="Enter originating office name"
              />
            )}
          </FormField>

          {(isGio || isClaimApproval) && (
            <>
              <FormField label="Case Reason">
                <Select
                  value={form.gio_case_reason || undefined}
                  onValueChange={(v) => handleChange("gio_case_reason", v)}
                >
                  <SelectTrigger>
                    <SelectValue placeholder="Select case reason" />
                  </SelectTrigger>
                  <SelectContent>
                    {(GIO_CASE_REASONS || []).map((r) => {
                      const value = typeof r === "string" ? r : r.value;

                      const label =
                        typeof r === "string" ? r.replace(/_/g, " ") : r.label;

                      return (
                        <SelectItem key={value} value={value}>
                          {label}
                        </SelectItem>
                      );
                    })}
                  </SelectContent>
                </Select>
              </FormField>

              <FormField label="Final Approval Amount (ETB)">
                <Input
                  type="number"
                  min="0"
                  step="0.01"
                  value={form.final_approval_amount}
                  onChange={(e) =>
                    handleChange("final_approval_amount", e.target.value)
                  }
                  placeholder="0"
                />
              </FormField>
            </>
          )}
        </div>

        <FormField label="Incident Description">
          <Textarea
            value={form.incident_description}
            onChange={(e) =>
              handleChange("incident_description", e.target.value)
            }
            rows={3}
          />
        </FormField>

        <FormField label="Remarks">
          <Textarea
            value={form.remarks}
            onChange={(e) => handleChange("remarks", e.target.value)}
            rows={2}
          />
        </FormField>

        {/* GIO SPECIAL HANDLING */}
        {(isGio || isClaimApproval) && (
          <div className="space-y-5 border-t pt-5">
            <div>
              <h3 className="text-base font-semibold">
                {isClaimApproval
                  ? "Claim Approval Special Handling"
                  : "GIO Special Handling"}
              </h3>
              <p className="text-xs text-muted-foreground">
                Manage garage, recovery, subrogation, reinsurance, rebid, and
                independent assessor information.
              </p>
            </div>

            {/* GARAGE */}
            <div className="rounded-lg border p-4 space-y-2">
              <h4 className="text-sm font-semibold">Garage Information</h4>

              <FormField label="Garage Name">
                <Input
                  value={form.garage_name}
                  onChange={(e) => handleChange("garage_name", e.target.value)}
                  placeholder="Enter garage name"
                />
              </FormField>
            </div>

            {/* THIRD PARTY RECOVERY */}
            <div className="rounded-lg border overflow-hidden">
              <div className="flex items-center justify-between gap-3 p-3 bg-muted/40">
                <div>
                  <h4 className="text-sm font-semibold">
                    Third-Party Recovery
                  </h4>
                  <p className="text-xs text-muted-foreground">
                    Is recovery applicable?
                  </p>
                </div>

                <YesNoSelect
                  value={form.is_recovery}
                  onChange={(v) => handleChange("is_recovery", v)}
                />
              </div>

              {form.is_recovery === "yes" && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 p-4">
                  <FormField label="Third-Party Name *">
                    <Input
                      value={form.third_party_name}
                      onChange={(e) =>
                        handleChange("third_party_name", e.target.value)
                      }
                    />
                  </FormField>

                  <FormField label="Third-Party Plate Number">
                    <Input
                      value={form.third_party_plate_number}
                      onChange={(e) =>
                        handleChange("third_party_plate_number", e.target.value)
                      }
                    />
                  </FormField>

                  <FormField label="Recovery Amount (ETB) *">
                    <Input
                      type="number"
                      min="0"
                      step="0.01"
                      value={form.recovery_amount}
                      onChange={(e) =>
                        handleChange("recovery_amount", e.target.value)
                      }
                    />
                  </FormField>

                  <FormField
                    label="Responsible Party Details"
                    className="md:col-span-2"
                  >
                    <Textarea
                      rows={2}
                      value={form.responsible_party_details}
                      onChange={(e) =>
                        handleChange(
                          "responsible_party_details",
                          e.target.value,
                        )
                      }
                    />
                  </FormField>
                </div>
              )}
            </div>

            {/* SUBROGATION */}
            <div className="rounded-lg border overflow-hidden">
              <div className="flex items-center justify-between gap-3 p-3 bg-muted/40">
                <div>
                  <h4 className="text-sm font-semibold">Subrogation</h4>
                  <p className="text-xs text-muted-foreground">
                    Is subrogation applicable?
                  </p>
                </div>

                <YesNoSelect
                  value={form.is_subrogation}
                  onChange={(v) => handleChange("is_subrogation", v)}
                />
              </div>

              {form.is_subrogation === "yes" && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 p-4">
                  <FormField label="Subrogation Against *">
                    <Input
                      value={form.subrogation_against}
                      onChange={(e) =>
                        handleChange("subrogation_against", e.target.value)
                      }
                    />
                  </FormField>

                  <FormField label="Responsible Party Contact">
                    <Input
                      value={form.responsible_party_contact}
                      onChange={(e) =>
                        handleChange(
                          "responsible_party_contact",
                          e.target.value,
                        )
                      }
                    />
                  </FormField>

                  <FormField label="Amount to Recover (ETB) *">
                    <Input
                      type="number"
                      min="0"
                      step="0.01"
                      value={form.amount_to_recover}
                      onChange={(e) =>
                        handleChange("amount_to_recover", e.target.value)
                      }
                    />
                  </FormField>

                  <FormField
                    label="Subrogation Description"
                    className="md:col-span-2"
                  >
                    <Textarea
                      rows={2}
                      value={form.subrogation_description}
                      onChange={(e) =>
                        handleChange("subrogation_description", e.target.value)
                      }
                    />
                  </FormField>
                </div>
              )}
            </div>

            {/* REINSURANCE */}
            <div className="rounded-lg border overflow-hidden">
              <div className="flex items-center justify-between gap-3 p-3 bg-muted/40">
                <div>
                  <h4 className="text-sm font-semibold">Reinsurance</h4>
                  <p className="text-xs text-muted-foreground">
                    Is reinsurance applicable?
                  </p>
                </div>

                <YesNoSelect
                  value={form.is_reinsurance}
                  onChange={(v) => handleChange("is_reinsurance", v)}
                />
              </div>

              {form.is_reinsurance === "yes" && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 p-4">
                  <FormField label="Reinsurer Name *">
                    <Input
                      value={form.reinsurer_name}
                      onChange={(e) =>
                        handleChange("reinsurer_name", e.target.value)
                      }
                    />
                  </FormField>

                  <FormField label="Treaty Reference">
                    <Input
                      value={form.treaty_reference}
                      onChange={(e) =>
                        handleChange("treaty_reference", e.target.value)
                      }
                    />
                  </FormField>

                  <FormField label="Reinsurance Type">
                    <Select
                      value={form.reinsurance_type}
                      onValueChange={(v) => handleChange("reinsurance_type", v)}
                    >
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="Treaty">Treaty</SelectItem>
                        <SelectItem value="Facultative">Facultative</SelectItem>
                      </SelectContent>
                    </Select>
                  </FormField>

                  <FormField label="Recoverable Amount (ETB) *">
                    <Input
                      type="number"
                      min="0"
                      step="0.01"
                      value={form.recoverable_amount}
                      onChange={(e) =>
                        handleChange("recoverable_amount", e.target.value)
                      }
                    />
                  </FormField>
                </div>
              )}
            </div>

            {/* REBID */}
            <div className="rounded-lg border overflow-hidden">
              <div className="flex items-center justify-between gap-3 p-3 bg-muted/40">
                <div>
                  <h4 className="text-sm font-semibold">Rebid</h4>
                  <p className="text-xs text-muted-foreground">
                    Is this claim subject to rebidding?
                  </p>
                </div>

                <YesNoSelect
                  value={form.is_rebid}
                  onChange={(v) => handleChange("is_rebid", v)}
                />
              </div>

              {form.is_rebid === "yes" && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 p-4">
                  <FormField
                    label="Participating Garages (comma-separated)"
                    className="md:col-span-2"
                  >
                    <Textarea
                      rows={2}
                      value={form.rebid_participating_garages}
                      onChange={(e) =>
                        handleChange(
                          "rebid_participating_garages",
                          e.target.value,
                        )
                      }
                      placeholder="Garage A, Garage B, Garage C"
                    />
                  </FormField>

                  <FormField
                    label="Rebid Winner Garage *"
                    className="md:col-span-2"
                  >
                    <Input
                      value={form.rebid_winner_garage}
                      onChange={(e) =>
                        handleChange("rebid_winner_garage", e.target.value)
                      }
                    />
                  </FormField>
                </div>
              )}
            </div>

            {/* INDEPENDENT ASSESSOR */}
            <div className="rounded-lg border overflow-hidden">
              <div className="flex items-center justify-between gap-3 p-3 bg-muted/40">
                <div>
                  <h4 className="text-sm font-semibold">
                    Independent Assessor
                  </h4>
                  <p className="text-xs text-muted-foreground">
                    Has an independent assessor been assigned?
                  </p>
                </div>

                <YesNoSelect
                  value={form.has_independent_assessor}
                  onChange={(v) => handleChange("has_independent_assessor", v)}
                />
              </div>

              {form.has_independent_assessor === "yes" && (
                <div className="p-4">
                  <FormField label="Independent Assessor Name *">
                    <Input
                      value={form.independent_assessor_name}
                      onChange={(e) =>
                        handleChange(
                          "independent_assessor_name",
                          e.target.value,
                        )
                      }
                    />
                  </FormField>
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      <DialogFooter>
        <Button variant="outline" onClick={() => onOpenChange(false)}>
          Cancel
        </Button>

        <Button onClick={handleSave} disabled={saving}>
          {saving ? "Saving..." : "Save Changes"}
        </Button>
      </DialogFooter>
    </>
  );
}

/**
 * @typedef {Object} EditClaimDialogProps
 * @property {EditableClaim | null} claim
 * @property {boolean} open
 * @property {(open: boolean) => void} onOpenChange
 * @property {() => void} [onSaved]
 */

/**
 * @param {EditClaimDialogProps} props
 */
export default function EditClaimDialog({
  claim,
  open,
  onOpenChange,
  onSaved,
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto">
        {open && claim && (
          <EditClaimForm
            key={claim.id}
            claim={claim}
            onOpenChange={onOpenChange}
            onSaved={onSaved}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}
