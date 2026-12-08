const TEMPLATES = {
  Motor: {
    name: "Motor Claim Document Checklist",
    description: "Required documents for Motor insurance claims.",
    conditional: [15, 22],
    items: [
      "Notification signed with both insured and driver",
      "Driver License (Verified against original)",
      "Underwriting Verification",
      "Accounts Verification (Outstanding Premium)",
      "Investigator Report signed",
      "Police Report",
      "Photograph of accident",
      "Ownership title book",
      "Survey Damage Assessment (Amharic)",
      "Bid process",
      "Repair estimation of garage or dealer",
      "Work Order",
      "Invoice check-up",
      "Repair check-up",
      "1% Payment confirmation doc (if insured chooses repair under own control)",
      "Discharge signed",
      "Excess Collected",
      "Contribution Collected",
      "Satisfaction Signed",
      "Salvage Collection-from the Garage",
      "Recovery (T/P fault) enrolled",
      "Towing & Guard if it is over 20% of repair cost collected",
      "Proximate Cause collected",
    ],
  },

  Marine: {
    name: "Marine Claim Document Checklist",
    description: "Required documents for Marine insurance claims.",
    conditional: [9, 17, 20],
    items: [
      "Duly completed claim notification form",
      "Original insurance policy or certificate",
      "Freight order/Transport order",
      "Freight agreement or contract of carriage",
      "Commercial invoice of goods",
      "Packing list and weight specification",
      "Truck waybill/Consignment note",
      "Delivery receipt or Goods Receiving Voucher (GRV)",
      "Police report, where applicable",
      "Surveyor's report establishing cause and extent of loss",
      "Written statement of driver explaining accident",
      "Valid driver's license",
      "Vehicle ownership certificate and registration document",
      "Letter of claim from owner of goods",
      "Evidence of carriers' legal liability",
      "Claim bill showing amount claimed",
      "Repair estimate or replacement cost, where applicable",
      "Photographs of damaged goods or accident scene",
      "Correspondence between carrier, cargo owner and insurer",
      "Court judgment or settlement agreement, where applicable",
    ],
  },
};

function makeCode(name, index) {
  return `${String(index + 1).padStart(2, "0")}_${name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_|_$/g, "")}`;
}

function httpError(message, statusCode = 400) {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
}

export default function createClaimDocumentChecklistService(prisma) {
  async function getOrCreateTemplate(tx, insuranceType, actor) {
    const config = TEMPLATES[insuranceType];

    if (!config) {
      throw httpError(
        `No checklist template is configured for ${insuranceType}.`,
        404,
      );
    }

    // Upsert prevents duplicate templates for the same insurance type.
    const template = await tx.documentChecklistTemplate.upsert({
      where: { insurance_type: insuranceType },
      update: {},
      create: {
        insurance_type: insuranceType,
        name: config.name,
        description: config.description,
        version: 1,
        is_active: true,
        created_by_id: actor.id || null,
        updated_by_id: actor.id || null,
        items: {
          create: config.items.map((name, index) => {
            const conditional = config.conditional.includes(index + 1);

            return {
              code: makeCode(name, index),
              name,
              sort_order: index + 1,
              is_required: !conditional,
              is_conditional: conditional,
              condition_note: conditional
                ? "Applicable only when the stated condition applies."
                : null,
            };
          }),
        },
      },
    });

    if (!template.is_active) {
      throw httpError("The checklist template is inactive.", 400);
    }

    return tx.documentChecklistTemplate.findUnique({
      where: { id: template.id },
      include: {
        items: {
          where: { is_active: true },
          orderBy: { sort_order: "asc" },
        },
      },
    });
  }

  async function initializeChecklist(claimId, actor = {}) {
    return prisma.$transaction(async (tx) => {
      const claim = await tx.claim.findFirst({
        where: { id: claimId, is_deleted: false },
        select: {
          id: true,
          claim_reference: true,
          claim_number: true,
          claimant_name: true,
          insurance_type: true,
        },
      });

      if (!claim) throw httpError("Claim not found.", 404);

      const template = await getOrCreateTemplate(
        tx,
        claim.insurance_type,
        actor,
      );

      if (!template.items.length) {
        throw httpError("The checklist template has no active items.");
      }

      const result = await tx.claimChecklistDocument.createMany({
        data: template.items.map((item) => ({
          claim_id: claimId,
          template_id: template.id,
          template_version: template.version,
          template_item_id: item.id,
          item_code: item.code,
          document_name: item.name,
          description: item.description,
          sort_order: item.sort_order,
          is_required: item.is_required,
          is_conditional: item.is_conditional,
          condition_note: item.condition_note,
          status: "Pending",
        })),
        skipDuplicates: true,
      });

      if (result.count > 0) {
        await tx.claimChecklistAuditLog.create({
          data: {
            claim_id: claimId,
            template_id: template.id,
            action: "INITIALIZED",
            actor_id: actor.id || null,
            actor_name: actor.name || actor.email || null,
            actor_role: actor.role || null,
            new_values: {
              template_name: template.name,
              template_version: template.version,
              documents_created: result.count,
            },
            ip_address: actor.ip || null,
            user_agent: actor.userAgent || null,
          },
        });
      }

      return {
        initialized: result.count > 0,
        message:
          result.count > 0
            ? "Checklist initialized successfully."
            : "Checklist already exists.",
        claim,
      };
    });
  }

  async function getChecklist(claimId) {
    const claim = await prisma.claim.findFirst({
      where: { id: claimId, is_deleted: false },
      select: {
        id: true,
        claim_reference: true,
        claim_number: true,
        claimant_name: true,
        insurance_type: true,
      },
    });

    if (!claim) throw httpError("Claim not found.", 404);

    const documents = await prisma.claimChecklistDocument.findMany({
      where: {
        claim_id: claimId,
        is_deleted: false,
      },
      include: {
        versions: {
          where: {
            is_current: true,
            is_deleted: false,
          },
          select: {
            id: true,
            version_number: true,
            original_filename: true,
            mime_type: true,
            file_size: true,
            uploaded_by_name: true,
            uploaded_by_role: true,
            createdAt: true,
          },
        },
      },
      orderBy: { sort_order: "asc" },
    });

    return { claim, documents };
  }

  return {
    initializeChecklist,
    getChecklist,
  };
}
