import { useState, useEffect } from "react";
import { Link } from "react-router-dom";
import api from "@/api/api";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useToast } from "@/components/ui/use-toast";
import {
  CheckCircle2,
  Clock,
  Circle,
  SkipForward,
  Pause,
  User,
  Building2,
  Play,
  Lock,
  FileText,
  ArrowUpRight,
  Flag,
  Wrench,
  RotateCcw,
  MessageSquare,
} from "lucide-react";
import {
  ACTIVITY_STATUS_COLORS,
  ROLE_LABELS,
  getStageLabel,
  getStageDescription,
  getEscalationChain,
  isEscalationStage,
  currentRoleForActivity,
  canActOnClaimDivisionStage,
  toCurrentApproverRole,
} from "@/lib/roleConfig";
import { findApproversByRoleAndLocation } from "@/lib/userMatching";
import { statusForCompletedStage } from "@/lib/statusMapping";
import StageRegistrationForm, {
  StageDataSummary,
  StageApprovalHistory,
} from "@/components/claims/StageRegistrationForm";
import { STAGE_FIELD_CONFIG } from "@/lib/stageFieldConfig";
import moment from "moment";

function buildStaffName(s) {
  if (!s) return "";
  return [s.first_name, s.middle_name].filter(Boolean).join(" ").trim();
}

async function attachStaffNames(users) {
  if (!users?.length) return users || [];
  const needsLookup = users.some(
    (u) => !u.full_name && !u.first_name && !u.middle_name,
  );
  if (!needsLookup) {
    return users.map((u) => ({
      ...u,
      full_name:
        u.full_name ||
        [u.first_name, u.middle_name].filter(Boolean).join(" ") ||
        u.email,
    }));
  }
  try {
    const staffRes = await api.get("/staff");
    const staffList = staffRes.data?.data || [];
    const nameByEmail = new Map(
      staffList.map((s) => [
        String(s.email || "").toLowerCase(),
        buildStaffName(s),
      ]),
    );
    return users.map((u) => {
      const fromStaff = nameByEmail.get(String(u.email || "").toLowerCase());
      const fromUser = [u.first_name, u.middle_name].filter(Boolean).join(" ");
      return {
        ...u,
        full_name: fromStaff || fromUser || u.full_name || u.email,
      };
    });
  } catch {
    return users.map((u) => ({
      ...u,
      full_name:
        u.full_name ||
        [u.first_name, u.middle_name].filter(Boolean).join(" ") ||
        u.email,
    }));
  }
}

const isGarageSelectionStage = (name = "") => {
  const n = (name || "").toLowerCase();
  if (n.includes("proforma")) return false;
  if (n.includes("bidding") && !n.includes("selection")) return false;
  return (
    n.includes("garage selection") ||
    n.includes("tender analysis") ||
    n.includes("select garage") ||
    (n.includes("tender") && n.includes("selection"))
  );
};

const stageInfoLabel = (name = "") => {
  const n = (name || "").toLowerCase();
  if (n.includes("survey") || n.includes("damage assessment"))
    return "See survey info";
  if (n.includes("bid") || n.includes("tender")) return "See bid info";
  if (n.includes("decision")) return "See decision info";
  if (n.includes("payment") || n.includes("discharge"))
    return "See payment info";
  if (n.includes("closure") || n.includes("closed"))
    return "See claim link info";
  return null; // no generic "See stage info"
};

const toPrismaStatus = (s) => {
  if (s === "In Progress") return "In_Progress";
  if (s === "On Hold") return "On_Hold";
  return s;
};

const toDisplayStatus = (s) => {
  if (s === "In_Progress") return "In Progress";
  if (s === "On_Hold") return "On Hold";
  return s;
};

function claimWorkflowStream(claim) {
  const reg = String(claim?.registration_type || "")
    .trim()
    .replace(/[\s-]+/g, "_")
    .toLowerCase();

  // Explicit registration type takes priority over office and stage.
  // New Claim Notification must always use the New Claim workflow.
  if (reg === "new_claim_notification") {
    return "New_Claim";
  }

  // Explicit Claim for Approval uses the approval workflow.
  if (reg === "claim_for_approval") {
    return "Claim_Approval";
  }

  // Fallback for records without an explicit registration type.
  const stage = String(claim?.workflow_stage || "").trim();

  if (
    stage.startsWith("Approval") ||
    claim?.originating_office_type === "District_Office"
  ) {
    return "Claim_Approval";
  }

  return "New_Claim";
}

const filterStagesForClaim = (stagesData, claim) => {
  const type = claim?.insurance_type;
  const stream = claimWorkflowStream(claim);
  let list = Array.isArray(stagesData) ? stagesData : [];

  // Independent streams
  list = list.filter((s) => (s.workflow_stream || "New_Claim") === stream);

  list = list.filter((s) => {
    const wt = s.workflow_type || "Claim_Division";
    return wt === "Claim_Division" || wt === "Both";
  });

  if (!type) {
    return list.sort((a, b) => a.stage_order - b.stage_order);
  }

  list = list.filter((s) => {
    const applicable = s.applicable_insurance_types;
    if (!applicable || applicable.length === 0) return true;
    return applicable.includes(type) || applicable.includes("All");
  });

  return list.sort((a, b) => a.stage_order - b.stage_order);
};

const isAdjusterAssignStage = (name = "") => {
  const n = name.toLowerCase();
  return (
    n.includes("assignment to adjuster") ||
    n.includes("principal assignment to adjuster") ||
    (n.includes("assign") && n.includes("adjuster"))
  );
};

const isPrincipalAssignStageName = (name = "", stageOrder = null) => {
  const normalizedName = String(name || "")
    .trim()
    .toLowerCase();

  // Principal selection is ONLY for Manager Assignment (Stage 3).
  return normalizedName === "manager assignment" && Number(stageOrder) === 3;
};

const isManagerAssignStageName = (name = "") => {
  const n = String(name || "").toLowerCase();
  return (
    n === "director assignment" ||
    n.includes("director assignment") ||
    n.includes("director assigns")
  );
};

const isSurveyRequestStage = (name = "") => {
  const n = (name || "").toLowerCase();
  return (
    n.includes("survey") &&
    (n.includes("damage assessment request") ||
      n === "survey & damage assessment request")
  );
};

const requiresFullRegistration = (stage, claim) =>
  claim?.workflow_type !== "GIO_Approval" &&
  claim?.registration_complete !== true &&
  isSurveyRequestStage(stage?.stage_name);

function toYesNo(v) {
  if (v === true || v === "Yes" || v === "yes") return "Yes";
  if (v === false || v === "No" || v === "no") return "No";
  return "No";
}

function buildRegistrationPrefill(claim, activity) {
  const prev = activity?.registration_data || {};
  const claimReg = claim?.registration_data || {};

  const classOfBusiness =
    prev.class_of_business ||
    claimReg.class_of_business ||
    claim?.insurance_type ||
    "";

  return {
    claim_reference: prev.claim_reference || claim?.claim_reference || "",
    notification_received_date:
      prev.notification_received_date ||
      claimReg.notification_received_date ||
      (claim?.submission_date
        ? String(claim.submission_date).slice(0, 10)
        : "") ||
      "",
    district_branch_name:
      prev.district_branch_name ||
      claimReg.district_branch_name ||
      claim?.originating_office ||
      "",
    class_of_business: classOfBusiness,
    plate_number:
      prev.plate_number || claimReg.plate_number || claim?.plate_number || "",
    insured_name:
      prev.insured_name || claimReg.insured_name || claim?.claimant_name || "",
    is_subrogation: toYesNo(
      prev.is_subrogation ?? claimReg.is_subrogation ?? claim?.is_subrogation,
    ),
    is_recovery: toYesNo(
      prev.is_recovery ?? claimReg.is_recovery ?? claim?.is_recovery,
    ),
    is_reinsurance: toYesNo(
      prev.is_reinsurance ?? claimReg.is_reinsurance ?? claim?.is_reinsurance,
    ),
    review_date: prev.review_date || new Date().toISOString().slice(0, 10),
    correction_comments: prev.correction_comments || "",
  };
}

const AMOUNT_SYNC_KEYS = [
  "final_payment_amount",
  "work_order_amount",
  "authorized_amount",
  "final_approval_amount",
  "claim_amount",
  "approved_amount",
];

function pickClaimAmountFromStageData(data = {}) {
  // 1) Direct amount fields
  for (const key of AMOUNT_SYNC_KEYS) {
    const v = data[key];
    if (v !== undefined && v !== null && v !== "" && !Number.isNaN(Number(v))) {
      return Number(v);
    }
  }

  // 2) Bid / Tender Process — amounts live on participants
  const participants = Array.isArray(data.bid_participants)
    ? data.bid_participants
    : [];
  if (participants.length > 0) {
    // Prefer explicitly selected row
    const selected = participants.find(
      (p) =>
        p.is_selected === true ||
        p.is_selected === "Yes" ||
        p.selected === true,
    );
    if (selected) {
      const n = Number(selected.bid_amount);
      if (!Number.isNaN(n) && n > 0) return n;
    }

    // Else lowest positive bid (common for repair estimates)
    const bids = participants
      .map((p) => Number(p.bid_amount))
      .filter((n) => !Number.isNaN(n) && n > 0);
    if (bids.length) return Math.min(...bids);
  }

  return null;
}

const getDelayDays = (activity) => {
  if (!activity?.delay_reason_at) return null;

  const start = new Date(activity.delay_reason_at);
  const end = activity.completed_at
    ? new Date(activity.completed_at)
    : new Date();

  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
    return null;
  }

  return Math.max(0, Math.floor((end.getTime() - start.getTime()) / 86400000));
};

export default function WorkflowTimeline({ claim, user, onActivityUpdated }) {
  const { toast } = useToast();
  const [stages, setStages] = useState([]);
  const [activities, setActivities] = useState([]);
  const [loading, setLoading] = useState(true);
  const [actionModal, setActionModal] = useState(null);
  const [comments, setComments] = useState("");
  const [reviewDate, setReviewDate] = useState("");
  const [adjusters, setAdjusters] = useState([]);
  const [principals, setPrincipals] = useState([]);
  const [manager, setManager] = useState([]);
  const [selectedAdjusterId, setSelectedAdjusterId] = useState("");
  const [selectedPrincipalId, setSelectedPrincipalId] = useState("");
  const [selectedManagerId, setselectedManagerId] = useState("");
  const [processing, setProcessing] = useState(false);
  const [completionChoice, setCompletionChoice] = useState("forward");
  const [actingUserName, setActingUserName] = useState(null);
  const [nameByEmail, setNameByEmail] = useState({});
  const [stageData, setStageData] = useState({});

  const [returnModalOpen, setReturnModalOpen] = useState(false);
  const [infoModal, setInfoModal] = useState(null);
  const [returningStage, setReturningStage] = useState(null);
  const [returnTargetOrder, setReturnTargetOrder] = useState("");
  const [returnComments, setReturnComments] = useState("");
  const [returnProcessing, setReturnProcessing] = useState(false);
  const [editInfoModal, setEditInfoModal] = useState(null); // { stage, activity }
  const [editStageData, setEditStageData] = useState({});
  const [editSaving, setEditSaving] = useState(false);

  const [delayReasonOpen, setDelayReasonOpen] = useState(false);
  const [delayReasonActivity, setDelayReasonActivity] = useState(null);
  const [delayReasonText, setDelayReasonText] = useState("");
  const [delayReasonSaving, setDelayReasonSaving] = useState(false);

  const openDelayReason = (activity) => {
    if (!activity?.id) {
      toast({
        title: "Activity not found",
        description: "This stage does not have an activity record yet.",
        variant: "destructive",
      });
      return;
    }

    setDelayReasonActivity(activity);
    setDelayReasonText("");
    setDelayReasonOpen(true);
  };

  const handleSaveDelayReason = async () => {
    if (!delayReasonActivity?.id) {
      toast({
        title: "Error",
        description: "Activity record not found.",
        variant: "destructive",
      });
      return;
    }

    if (!delayReasonText.trim()) {
      toast({
        title: "Validation Error",
        description: "Please enter a delay reason.",
        variant: "destructive",
      });
      return;
    }

    try {
      setDelayReasonSaving(true);

      await api.patch(
        `/claim-activities/${delayReasonActivity.id}/delay-reason`,
        {
          delayReason: delayReasonText.trim(),
        },
      );

      toast({
        title: "Success",
        description: "Delay reason saved successfully.",
      });

      setDelayReasonOpen(false);
      setDelayReasonActivity(null);
      setDelayReasonText("");

      // Refresh workflow activities
      if (typeof loadData === "function") {
        await loadData();
      }

      if (typeof onActivityUpdated === "function") {
        await onActivityUpdated();
      }
    } catch (error) {
      console.error("Save delay reason error:", error);

      toast({
        title: "Error",
        description:
          error.response?.data?.message ||
          "Failed to save delay reason. Please try again.",
        variant: "destructive",
      });
    } finally {
      setDelayReasonSaving(false);
    }
  };

  const isTerminal =
    claim?.status === "Rejected" ||
    claim?.status === "Claim_Closed" ||
    claim?.status === "Closed";

  const fetchWorkflowData = async (claimId, claimData) => {
    const [stagesRes, activitiesRes] = await Promise.all([
      api.get("/workflow-stages?is_active=true"),
      api.get(`/claim-activities/claim/${claimId}`),
    ]);
    const rawStages = (stagesRes.data?.data || stagesRes.data || []).sort(
      (a, b) => a.stage_order - b.stage_order,
    );
    const stagesData = filterStagesForClaim(rawStages, claimData);
    const activitiesData = (
      activitiesRes.data?.data ||
      activitiesRes.data ||
      []
    ).sort((a, b) => a.stage_order - b.stage_order);
    return { stagesData, activitiesData };
  };

  useEffect(() => {
    if (!claim?.id) return;
    let cancelled = false;
    (async () => {
      setLoading(true);
      try {
        const { stagesData, activitiesData } = await fetchWorkflowData(
          claim.id,
          claim,
        );
        if (!cancelled) {
          setStages(stagesData);
          setActivities(activitiesData);
        }
      } catch {
        // silent
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [claim, claim.id]);

  const loadData = async () => {
    if (!claim?.id) return;
    setLoading(true);
    try {
      const { stagesData, activitiesData } = await fetchWorkflowData(
        claim.id,
        claim,
      );
      setStages(stagesData);
      setActivities(activitiesData);
    } catch {
      // silent
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!user?.email) return;
    let cancelled = false;
    (async () => {
      const fromUser = [user.first_name, user.middle_name]
        .filter(Boolean)
        .join(" ")
        .trim();
      if (fromUser) {
        setActingUserName(fromUser);
        return;
      }
      if (user.full_name && !user.full_name.includes("@")) {
        const parts = user.full_name.trim().split(/\s+/);
        setActingUserName(parts.slice(0, 2).join(" "));
        return;
      }
      try {
        const res = await api.get("/staff");
        const list = res.data?.data || [];
        const s = list.find(
          (x) =>
            String(x.email || "").toLowerCase() ===
            String(user.email).toLowerCase(),
        );
        const name = buildStaffName(s);
        if (!cancelled && name) setActingUserName(name);
      } catch (error) {
        console.error("Failed to load staff name:", error);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [user?.email, user?.first_name, user?.middle_name, user?.full_name]);

  useEffect(() => {
    let cancelled = false;
    api
      .get("/staff")
      .then((res) => {
        if (cancelled) return;
        const map = {};
        for (const s of res.data?.data || []) {
          const email = String(s.email || "").toLowerCase();
          const name = [s.first_name, s.middle_name].filter(Boolean).join(" ");
          if (email && name) map[email] = name;
        }
        setNameByEmail(map);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  const showPersonName = (value) => {
    if (!value) return "";
    const s = String(value);
    if (!s.includes("@")) return s;
    return nameByEmail[s.toLowerCase()] || s;
  };

  const getActivityForStage = (stage) => {
    if (!stage) return null;

    return (
      activities.find(
        (activity) =>
          activity.stage_name === stage.stage_name &&
          Number(activity.stage_order) === Number(stage.stage_order) &&
          (!stage.department || activity.department === stage.department),
      ) || null
    );
  };

  const isMyStage = (stage, activity) => {
    if (user?.role === "admin") return true;

    // Escalation stages: who currently holds the stage
    if (isEscalationStage(stage.stage_name)) {
      const current = currentRoleForActivity(stage, activity);
      // exact holder OR higher role in Claim Division hierarchy
      return (
        current === user?.role ||
        canActOnClaimDivisionStage(user?.role, current)
      );
    }

    // Normal stages: stage's responsible_role OR higher in hierarchy
    return (
      stage.responsible_role === user?.role ||
      canActOnClaimDivisionStage(user?.role, stage.responsible_role)
    );
  };

  const visibleStages = stages.filter((stage) => {
    const activity = getActivityForStage(stage);
    return toDisplayStatus(activity?.status || "Pending") !== "Skipped";
  });

  const canActOnStage = (stage) => {
    const activity = getActivityForStage(stage);

    if (!isMyStage(stage, activity)) return false;

    const previousStages = stages
      .filter(
        (s) =>
          Number(s.stage_order) < Number(stage.stage_order) &&
          (!stage.department || s.department === stage.department),
      )
      .sort((a, b) => Number(b.stage_order) - Number(a.stage_order));

    const prev = previousStages[0];

    if (!prev) return true;

    const prevAct = getActivityForStage(prev);
    const prevStatus = toDisplayStatus(prevAct?.status || "Pending");

    return prevStatus === "Completed" || prevStatus === "Skipped";
  };

  const loadPrincipals = async () => {
    try {
      let list = [];
      try {
        const res = await api.get("/users/lookup?role=principal_claim_officer");
        list = res.data?.data ?? res.data ?? [];
      } catch {
        list = [];
      }
      if (!Array.isArray(list) || list.length === 0) {
        const resAll = await api.get("/users");
        const all = resAll.data?.data ?? resAll.data ?? [];
        list = (Array.isArray(all) ? all : []).filter(
          (u) =>
            u.role === "principal_claim_officer" ||
            u.role === "principal_claim" ||
            String(u.role || "")
              .toLowerCase()
              .includes("principal"),
        );
      }
      const active = (Array.isArray(list) ? list : []).filter(
        (u) => u.is_active !== false,
      );
      setPrincipals(await attachStaffNames(active));
    } catch (err) {
      console.error("Load principals failed", err);
      setPrincipals([]);
    }
  };

  const loadManagersForDirector = async () => {
    try {
      const [gioRes, cdRes] = await Promise.all([
        api.get("/users/lookup?role=gio_claim_manager"),
        api.get("/users/lookup?role=claim_manager"),
      ]);
      const gio = (gioRes.data?.data || []).filter(
        (u) => u.is_active !== false,
      );
      const cd = (cdRes.data?.data || []).filter((u) => u.is_active !== false);
      setManager(await attachStaffNames([...gio, ...cd]));
    } catch {
      setManager([]);
    }
  };

  const loadAdjusters = async () => {
    try {
      let list = [];
      try {
        const res = await api.get("/users/lookup?role=claim_adjuster");
        list = res.data?.data ?? res.data ?? [];
      } catch {
        list = [];
      }
      if (!Array.isArray(list) || list.length === 0) {
        const resAll = await api.get("/users");
        const all = resAll.data?.data ?? resAll.data ?? [];
        list = (Array.isArray(all) ? all : []).filter(
          (u) => u.role === "claim_adjuster",
        );
      }
      const active = (Array.isArray(list) ? list : []).filter(
        (u) => u.is_active !== false,
      );
      setAdjusters(await attachStaffNames(active));
    } catch (err) {
      console.error("Load adjusters failed", err);
      setAdjusters([]);
    }
  };

  const openActionModal = async (stage, activity, newStatus) => {
    if (isTerminal) {
      toast({
        title: claim?.status === "Rejected" ? "Claim rejected" : "Claim closed",
        description:
          claim?.status === "Rejected"
            ? "Workflow actions are disabled. History is kept."
            : "This claim is closed.",
        variant: "destructive",
      });
      return;
    }

    if (!isMyStage(stage, activity)) {
      const current = currentRoleForActivity(stage, activity);
      toast({
        title: "Not your turn",
        description: `This stage currently needs action from ${ROLE_LABELS[current] || current}.`,
        variant: "destructive",
      });
      return;
    }
    if (!canActOnStage(stage) && newStatus !== "On Hold") {
      toast({
        title: "Complete previous stage first",
        description:
          "This workflow is sequential. Complete the previous stage before acting here.",
        variant: "destructive",
      });
      return;
    }

    if (requiresFullRegistration(stage, claim) && newStatus !== "On Hold") {
      toast({
        title: "Complete full registration first",
        description:
          "Fill policy number, claim amount, and incident date, then return to complete this stage.",
        variant: "destructive",
      });
      return;
    }

    const isRegStage =
      stage.stage_name === "Claim Receipt & Registration" ||
      stage.stage_name === "Approval Case Registration";

    // Prefer activity data, then claim fields (registration / return correction)
    const prefill = isRegStage
      ? buildRegistrationPrefill(claim, activity)
      : { ...(activity?.registration_data || {}) };

    setActionModal({ stage, activity, newStatus });
    setComments(activity?.comments || prefill.correction_comments || "");
    setStageData(prefill);
    setReviewDate(prefill.review_date || "");
    setSelectedAdjusterId(
      activity?.registration_data?.assigned_adjuster_id || "",
    );
    setSelectedPrincipalId(
      activity?.registration_data?.principal_of_claim_id || "",
    );
    setselectedManagerId(
      activity?.registration_data?.manager_of_claim_id || "",
    );
    setCompletionChoice("forward");

    // Closure: prefer activity data; else claim-level recovery flags
    if (
      stage.stage_name === "Closure" ||
      stage.stage_name === "Approval Case Closure"
    ) {
      const fromActivity = activity?.registration_data || {};
      setStageData({
        is_recovery:
          fromActivity.is_recovery ??
          (claim?.is_recovery
            ? "Yes"
            : claim?.is_recovery === false
              ? "No"
              : ""),
        is_subrogation:
          fromActivity.is_subrogation ??
          (claim?.is_subrogation
            ? "Yes"
            : claim?.is_subrogation === false
              ? "No"
              : ""),
        is_reinsurance:
          fromActivity.is_reinsurance ??
          (claim?.is_reinsurance
            ? "Yes"
            : claim?.is_reinsurance === false
              ? "No"
              : ""),
        final_status_remark: fromActivity.final_status_remark || "",
        claim_closed_date:
          fromActivity.claim_closed_date ||
          new Date().toISOString().slice(0, 10),
        ...fromActivity,
      });
    }

    if (isAdjusterAssignStage(stage.stage_name)) await loadAdjusters();
    if (
      isPrincipalAssignStageName(stage.stage_name, stage.stage_order) ||
      isNewClaimPrincipalAssignmentStage(stage, claim)
    ) {
      await loadPrincipals();
    }
    if (isManagerAssignStageName(stage.stage_name))
      await loadManagersForDirector();
  };

  const openReturnModal = (stage) => {
    if (isTerminal) {
      toast({
        title: claim?.status === "Rejected" ? "Claim rejected" : "Claim closed",
        description: "Return is not allowed on this claim.",
        variant: "destructive",
      });
      return;
    }
    setReturningStage(stage);
    setReturnTargetOrder("");
    setReturnComments("");
    setReturnModalOpen(true);
  };

  const openEditStageInfo = (stage, activity) => {
    if (isTerminal) {
      toast({
        title: "Claim closed",
        description:
          "Stage data cannot be edited on a closed or rejected claim.",
        variant: "destructive",
      });
      return;
    }
    setEditInfoModal({ stage, activity });
    setEditStageData({ ...(activity?.registration_data || {}) });
  };

  const handleSaveStageEdit = async () => {
    if (!editInfoModal?.stage) return;
    setEditSaving(true);
    try {
      const { stage, activity } = editInfoModal;
      const payload = { ...editStageData };

      if (activity?.id) {
        await api.put(`/claim-activities/${activity.id}`, {
          registration_data: payload,
        });
      } else {
        await api.post("/claim-activities", {
          claim_id: claim.id,
          claim_reference: claim.claim_reference,
          stage_name: stage.stage_name,
          stage_order: stage.stage_order,
          status: activity?.status || "Completed",
          department: stage.department,
          registration_data: payload,
        });
      }

      const claimPatch = {};

      // Prefer explicit amount keys from stage form
      const amount = pickClaimAmountFromStageData(payload);
      if (amount != null) {
        claimPatch.claim_amount = amount;
        // Keep GIO final approval in sync when that field is edited
        if (
          payload.final_approval_amount !== undefined &&
          payload.final_approval_amount !== null &&
          payload.final_approval_amount !== ""
        ) {
          claimPatch.final_approval_amount = Number(
            payload.final_approval_amount,
          );
        }
      }

      // Also: any currency-type field from STAGE_FIELD_CONFIG for this stage
      const stageFields = STAGE_FIELD_CONFIG[stage.stage_name] || [];
      for (const f of stageFields) {
        if (f.type !== "currency") continue;
        const v = payload[f.key];
        if (
          v !== undefined &&
          v !== null &&
          v !== "" &&
          !Number.isNaN(Number(v))
        ) {
          claimPatch.claim_amount = Number(v);
          if (f.key === "final_approval_amount") {
            claimPatch.final_approval_amount = Number(v);
          }
          break;
        }
      }

      if (
        stage.stage_name === "Closure" ||
        stage.stage_name === "Approval Case Closure"
      ) {
        const toBool = (v) => v === "Yes" || v === true;
        if (payload.is_recovery !== undefined)
          claimPatch.is_recovery = toBool(payload.is_recovery);
        if (payload.is_subrogation !== undefined)
          claimPatch.is_subrogation = toBool(payload.is_subrogation);
        if (payload.is_reinsurance !== undefined)
          claimPatch.is_reinsurance = toBool(payload.is_reinsurance);
      }

      if (Object.keys(claimPatch).length) {
        await api.put(`/claims/${claim.id}`, claimPatch);
      } else {
        // Optional: surface that nothing mapped to claim amount
        console.warn(
          "Stage edit saved registration_data only; no amount key found in",
          Object.keys(payload),
        );
      }

      toast({
        title: "Stage data updated",
        description:
          claimPatch.claim_amount != null
            ? `Claim amount set to ${Number(claimPatch.claim_amount).toLocaleString()} ETB.`
            : `"${getStageLabel(stage.stage_name)}" saved (no amount field to sync).`,
      });

      setEditInfoModal(null);
      setEditStageData({});
      await loadData();
      // Parent must refresh claim row (ClaimDetail.refreshClaim)
      await onActivityUpdated?.();
    } catch (e) {
      toast({
        title: "Error",
        description: e.response?.data?.message || "Failed to save stage data",
        variant: "destructive",
      });
    } finally {
      setEditSaving(false);
    }
  };

  const earlierStagesFor = (stage) =>
    stages
      .filter(
        (s) =>
          Number(s.stage_order) < Number(stage.stage_order) &&
          (!stage.department || s.department === stage.department),
      )
      .sort((a, b) => Number(b.stage_order) - Number(a.stage_order));

  const handleReturnConfirm = async () => {
    if (isTerminal) {
      toast({
        title: "Claim rejected",
        description: "No further stage actions.",
        variant: "destructive",
      });
      return;
    }
    if (!returningStage) return;
    if (!returnTargetOrder) {
      toast({
        title: "Select a stage",
        description: "Choose which earlier stage to return this claim to.",
        variant: "destructive",
      });
      return;
    }
    if (!returnComments.trim()) {
      toast({
        title: "Comments required",
        description: "Explain why this claim is being returned.",
        variant: "destructive",
      });
      return;
    }

    setReturnProcessing(true);
    try {
      const targetOrder = Number(returnTargetOrder);
      const targetStage = stages.find((s) => s.stage_order === targetOrder);
      if (!targetStage) throw new Error("Target stage not found");

      const now = new Date().toISOString();
      const actorName = actingUserName || user.full_name || user.email;

      const targetRole = targetStage.responsible_role;
      let nextOwnerId = null;
      let nextOwnerName = null;

      try {
        const recipients = await findApproversByRoleAndLocation(
          targetRole,
          claim,
        );
        if (recipients[0]) {
          nextOwnerId = recipients[0].id;
          nextOwnerName =
            recipients[0].full_name || recipients[0].email || null;
        }
      } catch {
        /* ignore */
      }

      const targetActivity = getActivityForStage(targetStage);
      if (
        targetActivity?.responsible_user_id &&
        targetActivity?.responsible_role === targetRole
      ) {
        nextOwnerId = targetActivity.responsible_user_id;
        nextOwnerName = targetActivity.responsible_user_name || nextOwnerName;
      }

      const inRangeStages = stages.filter(
        (s) =>
          Number(s.stage_order) >= Number(targetStage.stage_order) &&
          Number(s.stage_order) <= Number(returningStage.stage_order) &&
          (!returningStage.department ||
            s.department === returningStage.department),
      );

      for (const s of inRangeStages) {
        const existingActivity = getActivityForStage(s);
        const isTarget = s.stage_order === targetStage.stage_order;
        const resetData = isTarget
          ? {
              status: "In_Progress",
              started_at: now,
              completed_at: null,
              comments: `Returned for correction: ${returnComments}`,
              responsible_role: targetRole,
              responsible_user_id: nextOwnerId,
              responsible_user_name: nextOwnerName,
            }
          : {
              status: "Pending",
              started_at: null,
              completed_at: null,
              comments: null,
              responsible_user_id: null,
              responsible_user_name: null,
            };

        if (existingActivity) {
          await api.put(`/claim-activities/${existingActivity.id}`, resetData);
        } else if (isTarget) {
          await api.post("/claim-activities", {
            claim_id: claim.id,
            claim_reference: claim.claim_reference,
            stage_name: s.stage_name,
            stage_order: s.stage_order,
            department: s.department,
            ...resetData,
          });
        }
      }

      await api.put(`/claims/${claim.id}`, {
        workflow_stage: targetStage.stage_name,
        workflow_stage_order: targetStage.stage_order,
        current_department: targetStage.department,
        status: "Returned_for_Correction",
        current_owner_id: nextOwnerId,
        current_owner_name: nextOwnerName,
        current_approver_role: toCurrentApproverRole(targetRole),
      });

      await api.post("/claim-actions", {
        claim_id: claim.id,
        action_type: "Returned",
        action_by_id: user.id,
        action_by_name: actorName,
        action_by_role: ROLE_LABELS[user.role] || user.role,
        comments: `Returned from "${returningStage.stage_name}" to "${targetStage.stage_name}": ${returnComments}`,
      });

      try {
        const recipients = await findApproversByRoleAndLocation(
          targetStage.responsible_role,
          claim,
        );
        await Promise.all(
          recipients.slice(0, 5).map((u) =>
            api.post("/notifications", {
              user_id: u.id,
              claim_id: claim.id,
              claim_reference: claim.claim_reference,
              title: `Claim returned: ${claim.claim_reference}`,
              message: `${actorName} returned this claim to "${targetStage.stage_name}" for correction. Reason: ${returnComments}`,
              type: "claim_returned",
            }),
          ),
        );
      } catch {
        // notification failure shouldn't block the return itself
      }

      toast({
        title: "Claim returned",
        description: `Sent back to "${targetStage.stage_name}".`,
      });
      setReturnModalOpen(false);
      setReturningStage(null);
      setReturnTargetOrder("");
      setReturnComments("");
      await loadData();
      if (onActivityUpdated) onActivityUpdated();
    } catch (e) {
      toast({
        title: "Error",
        description: e.response?.data?.message || "Failed to return claim.",
        variant: "destructive",
      });
    } finally {
      setReturnProcessing(false);
    }
  };

  const isNewClaimPrincipalAssignmentStage = (stage, claim) => {
    return (
      claim?.workflow_type === "Claim_Division" &&
      claim?.registration_type === "New_Claim_Notification" &&
      stage?.stage_name === "Claim Review & Assignment" &&
      Number(stage?.stage_order) === 2
    );
  };

  const isAssignmentStage =
    actionModal?.stage && isAdjusterAssignStage(actionModal.stage.stage_name);

  const isNewClaimPrincipalAssignStage =
    !!actionModal?.stage &&
    isNewClaimPrincipalAssignmentStage(actionModal.stage, claim);

  const isPrincipalAssignStage =
    !!actionModal?.stage &&
    (isPrincipalAssignStageName(
      actionModal.stage.stage_name,
      actionModal.stage.stage_order,
    ) ||
      isNewClaimPrincipalAssignStage);

  const isManagerAssignStage =
    actionModal?.stage &&
    isManagerAssignStageName(actionModal.stage.stage_name);

  /** Match API/DB stage names to ESCALATION_CHAINS keys */
  const resolveEscalationStageName = (name) => {
    if (!name) return null;
    if (isEscalationStage(name)) return name;
    const n = String(name).trim().toLowerCase();
    const keys = [
      "Decision",
      "Work Order / Payment Authorization",
      "Discharge & Payment Approval",
      "Closure",
      "Approval Review",
    ];
    return (
      keys.find((k) => k.toLowerCase() === n) ||
      keys.find(
        (k) => n.includes(k.toLowerCase()) || k.toLowerCase().includes(n),
      ) ||
      null
    );
  };

  const escalationKey = actionModal?.stage
    ? resolveEscalationStageName(actionModal.stage.stage_name)
    : null;

  const chainForModal = escalationKey
    ? getEscalationChain(escalationKey)
    : null;

  // Who is acting on this escalation step
  const modalCurrentRole = (() => {
    if (!actionModal?.stage) return null;
    if (!chainForModal?.length) {
      return (
        currentRoleForActivity(actionModal.stage, actionModal.activity) ||
        actionModal.stage.responsible_role
      );
    }
    const fromAct = actionModal.activity?.responsible_role;
    if (fromAct && chainForModal.includes(fromAct)) return fromAct;
    if (user?.role && chainForModal.includes(user.role)) return user.role;
    return chainForModal[0];
  })();

  const nextRole =
    chainForModal && modalCurrentRole
      ? (() => {
          const idx = chainForModal.indexOf(modalCurrentRole);
          if (idx === -1 || idx >= chainForModal.length - 1) return null;
          return chainForModal[idx + 1];
        })()
      : null;

  // Show "Approve & Finalize" + "Forward to …" only when there is a next role
  const showTierChoice =
    actionModal?.newStatus === "Completed" && !!escalationKey && !!nextRole;

  const handleAction = async () => {
    if (!actionModal) return;
    if (isTerminal) {
      toast({
        title: "Claim rejected",
        description: "No further stage actions.",
        variant: "destructive",
      });
      return;
    }
    if (!actionModal) return;

    if (isAssignmentStage && !selectedAdjusterId) {
      toast({
        title: "Required field",
        description: "Please select a claim adjuster to assign.",
        variant: "destructive",
      });
      return;
    }

    if (
      actionModal.newStatus === "Completed" &&
      isNewClaimPrincipalAssignStage &&
      !selectedPrincipalId
    ) {
      toast({
        title: "Principal of Claim required",
        description:
          "Please select a Principal of Claim before completing this stage.",
        variant: "destructive",
      });
      return;
    }

    if (
      actionModal.newStatus === "Completed" &&
      isManagerAssignStageName(actionModal.stage?.stage_name || "") &&
      !selectedManagerId
    ) {
      toast({
        title: "Required field",
        description: "Please select a Claim Manager or GIO Claim Manager.",
        variant: "destructive",
      });
      return;
    }

    setProcessing(true);
    try {
      const stage = actionModal.stage;
      const existing = actionModal.activity;
      const uiStatus = actionModal.newStatus;
      if (requiresFullRegistration(stage, claim) && uiStatus !== "On Hold") {
        toast({
          title: "Complete full registration first",
          description:
            "Open Complete registration, save full details, then complete this stage.",
          variant: "destructive",
        });
        setProcessing(false);
        return;
      }
      const prismaStatus = toPrismaStatus(uiStatus);
      const now = new Date().toISOString();
      const rawName =
        actingUserName ||
        [user?.first_name, user?.middle_name]
          .filter(Boolean)
          .join(" ")
          .trim() ||
        null ||
        (user?.full_name && !String(user.full_name).includes("@")
          ? user.full_name
          : null);

      // Admin (and similar) may have no staff name — use role label instead of blocking
      const actorName =
        rawName ||
        (user?.role === "admin"
          ? ROLE_LABELS.admin || "System Administrator"
          : null) ||
        ROLE_LABELS[user?.role] ||
        null;

      if (!actorName || String(actorName).includes("@")) {
        toast({
          title: "Name not loaded",
          description:
            "Your staff first/middle name is missing. Update your user profile or staff record.",
          variant: "destructive",
        });
        setProcessing(false);
        return;
      }

      // ---- FORWARD within the same stage (escalation, not stage change) ----
      if (
        uiStatus === "Completed" &&
        showTierChoice &&
        completionChoice === "forward"
      ) {
        const next = nextRole;
        if (!next) {
          toast({
            title: "Cannot forward",
            description: "No next role in the escalation chain.",
            variant: "destructive",
          });
          setProcessing(false);
          return;
        }

        const approvals = [
          ...(stageData?.approvals || []),
          {
            role: modalCurrentRole,
            role_label: ROLE_LABELS[modalCurrentRole] || modalCurrentRole,
            name: actorName,
            at: now,
            comments,
          },
        ];
        const updatedRegData = { ...stageData, approvals };

        let nextOwnerId = null;
        let nextOwnerName = null;
        try {
          const recipients = await findApproversByRoleAndLocation(next, claim);
          if (recipients[0]) {
            nextOwnerId = recipients[0].id;
            nextOwnerName =
              recipients[0].full_name || recipients[0].email || null;
          }
        } catch {
          /* ignore */
        }

        if (existing) {
          await api.put(`/claim-activities/${existing.id}`, {
            status: "In_Progress",
            responsible_role: next,
            responsible_user_id: nextOwnerId,
            responsible_user_name: nextOwnerName,
            registration_data: updatedRegData,
            comments: comments.trim() || existing?.comments || "",
          });
        } else {
          await api.post("/claim-activities", {
            claim_id: claim.id,
            claim_reference: claim.claim_reference,
            stage_name: stage.stage_name,
            stage_order: stage.stage_order,
            status: "In_Progress",
            responsible_role: next,
            responsible_user_id: nextOwnerId,
            responsible_user_name: nextOwnerName,
            department: stage.department,
            registration_data: updatedRegData,
            started_at: now,
            comments,
          });
        }

        await api.post("/claim-actions", {
          claim_id: claim.id,
          action_type: "Forwarded",
          action_by_id: user.id,
          action_by_name: actorName,
          action_by_role: ROLE_LABELS[user.role] || user.role,
          comments: `${comments ? `${comments} · ` : ""}Forwarded "${stage.stage_name}" to ${ROLE_LABELS[next] || next}`,
        });

        await api.put(`/claims/${claim.id}`, {
          current_approver_role: toCurrentApproverRole(next),
          current_owner_id: nextOwnerId,
          current_owner_name: nextOwnerName,
        });

        try {
          const recipients = await findApproversByRoleAndLocation(next, claim);
          await Promise.all(
            recipients.slice(0, 5).map((u) =>
              api.post("/notifications", {
                user_id: u.id,
                claim_id: claim.id,
                claim_reference: claim.claim_reference,
                title: `Action needed: ${stage.stage_name}`,
                message: `${actorName} forwarded "${stage.stage_name}" on claim ${claim.claim_reference} to you as ${ROLE_LABELS[next] || next}.`,
                type: "approval_required",
              }),
            ),
          );
        } catch {
          // notification failure shouldn't block forwarding
        }

        toast({
          title: "Forwarded",
          description: `${stage.stage_name} forwarded to ${ROLE_LABELS[next] || next}.`,
        });
        setActionModal(null);
        setComments("");
        setStageData({});
        setCompletionChoice("forward");
        await loadData();
        if (onActivityUpdated) onActivityUpdated();
        setProcessing(false);
        return;
      }

      // ---- NORMAL COMPLETION path (non-escalation stage, or Finalize, or last-in-chain) ----
      let registrationData = { ...stageData };

      if (isAssignmentStage) {
        registrationData = {
          ...registrationData,
          review_date: reviewDate || "",
          assigned_adjuster_id: selectedAdjusterId,
          assigned_adjuster_name:
            adjusters.find((a) => a.id === selectedAdjusterId)?.full_name ||
            adjusters.find((a) => a.id === selectedAdjusterId)?.email ||
            "",
        };
      }
      if (isPrincipalAssignStage) {
        const principal = principals.find((p) => p.id === selectedPrincipalId);
        registrationData = {
          ...registrationData,
          principal_of_claim_id: selectedPrincipalId || "",
          principal_of_claim_name:
            principal?.full_name || principal?.email || "",
          manager_comments: comments || "",
        };
      }
      if (isManagerAssignStage) {
        const selectedManager = manager.find((p) => p.id === selectedManagerId);

        registrationData = {
          ...registrationData,
          manager_of_claim_id: selectedManagerId || "",
          manager_of_claim_name:
            selectedManager?.full_name || selectedManager?.email || "",
          manager_name:
            selectedManager?.full_name || selectedManager?.email || "",
          assigned_manager_role: selectedManager?.role || "",
          director_path:
            selectedManager?.role === "gio_claim_manager"
              ? "GIO"
              : selectedManager?.role === "claim_manager"
                ? "CLAIM_APPROVAL"
                : "",
          director_comments: comments || "",
        };
      }
      if (isEscalationStage(stage.stage_name) && uiStatus === "Completed") {
        registrationData.approvals = [
          ...(registrationData.approvals || []),
          {
            role: modalCurrentRole,
            role_label: ROLE_LABELS[modalCurrentRole] || modalCurrentRole,
            name: actorName,
            at: now,
            comments,
          },
        ];
      }

      let claimAmountFromBids = null;
      if (
        prismaStatus === "Completed" &&
        (stage.stage_name === "Bid / Tender Process" ||
          String(stage.stage_name || "")
            .toLowerCase()
            .includes("bid") ||
          String(stage.stage_name || "")
            .toLowerCase()
            .includes("tender"))
      ) {
        const participants = Array.isArray(registrationData.bid_participants)
          ? registrationData.bid_participants
          : [];

        const amounts = participants
          .map((p) => Number(p.bid_amount))
          .filter((n) => !Number.isNaN(n) && n > 0);

        if (amounts.length > 0) {
          const selected = participants.find(
            (p) => p.is_selected && Number(p.bid_amount) > 0,
          );
          claimAmountFromBids = selected
            ? Number(selected.bid_amount)
            : Math.min(...amounts);
        }
      }

      let claimAmountFromPayment = null;
      if (
        stage.stage_name === "Discharge & Payment Preparation" &&
        stageData?.final_payment_amount !== undefined &&
        stageData?.final_payment_amount !== null &&
        stageData?.final_payment_amount !== "" &&
        !Number.isNaN(Number(stageData.final_payment_amount))
      ) {
        claimAmountFromPayment = parseFloat(
          String(stageData.final_payment_amount),
        );
      }

      // Handle Director Assignment through the dedicated backend transaction.
      // This must run BEFORE updating ClaimActivity or creating ClaimAction below.
      if (
        prismaStatus === "Completed" &&
        stage.stage_name === "Director Assignment"
      ) {
        const selectedManager = manager.find(
          (person) => person.id === selectedManagerId,
        );

        if (!selectedManager) {
          toast({
            title: "Select manager",
            description: "Choose a Claim Manager or GIO Claim Manager.",
            variant: "destructive",
          });
          return;
        }

        if (
          !["gio_claim_manager", "claim_manager"].includes(
            selectedManager.role?.toLowerCase(),
          )
        ) {
          toast({
            title: "Invalid manager",
            description:
              "Director must assign a Claim Manager or GIO Claim Manager.",
            variant: "destructive",
          });
          return;
        }

        await api.post(`/claims/${claim.id}/complete-stage`, {
          comments: comments.trim(),
          action_taken: comments,
          assign_user_id: selectedManager.id,
          assign_user_name:
            selectedManager.full_name || selectedManager.email || "",
          assign_user_role: selectedManager.role,
        });

        toast({
          title: "Workflow assigned successfully",
          description:
            selectedManager.role.toLowerCase() === "gio_claim_manager"
              ? "The GIO workflow has been activated."
              : "The Claim Approval workflow has been activated.",
        });

        setActionModal(null);
        setComments("");
        setReviewDate("");
        setSelectedAdjusterId("");
        setSelectedPrincipalId("");
        setselectedManagerId("");
        setCompletionChoice("forward");
        setStageData({});

        await loadData();

        if (onActivityUpdated) onActivityUpdated();

        return;
      }

      const activityData = {
        status: prismaStatus,
        comments: comments || existing?.comments || "",
        responsible_user_id: user.id,
        responsible_user_name: actorName,
        responsible_role: (() => {
          const key = resolveEscalationStageName(stage.stage_name);
          const chain = key ? getEscalationChain(key) : null;
          if (chain?.length) {
            if (prismaStatus === "In_Progress" && !existing?.responsible_role) {
              return chain[0];
            }
            return modalCurrentRole || chain[0];
          }
          return user.role;
        })(),
        department: stage.department,
        registration_data: registrationData,
        started_at:
          prismaStatus === "In_Progress" && !existing?.started_at
            ? now
            : existing?.started_at || null,
        completed_at:
          prismaStatus === "Completed" ? now : existing?.completed_at || null,
      };

      if (existing) {
        await api.put(`/claim-activities/${existing.id}`, activityData);
      } else {
        await api.post("/claim-activities", {
          claim_id: claim.id,
          claim_reference: claim.claim_reference,
          stage_name: stage.stage_name,
          stage_order: stage.stage_order,
          ...activityData,
        });
      }

      const principalName =
        principals.find((p) => p.id === selectedPrincipalId)?.full_name ||
        principals.find((p) => p.id === selectedPrincipalId)?.email ||
        "";
      const managerName =
        manager.find((p) => p.id === selectedManagerId)?.full_name ||
        manager.find((p) => p.id === selectedManagerId)?.email ||
        "";
      const adjusterName =
        adjusters.find((a) => a.id === selectedAdjusterId)?.full_name ||
        adjusters.find((a) => a.id === selectedAdjusterId)?.email ||
        "";

      await api.post("/claim-actions", {
        claim_id: claim.id,
        action_type:
          isNewClaimPrincipalAssignStage && prismaStatus === "Completed"
            ? "Forwarded"
            : prismaStatus === "Completed"
              ? "Approved"
              : "Comment",
        action_by_id: user.id,
        action_by_name: actorName,
        action_by_role: ROLE_LABELS[user.role] || user.role,
        comments:
          (comments ? `${comments} · ` : "") +
          `${uiStatus}: ${stage.stage_name}` +
          (showTierChoice && completionChoice === "finalize"
            ? " · Finalized (no further sign-off)"
            : "") +
          (isPrincipalAssignStage && principalName
            ? ` · Principal: ${principalName}`
            : "") +
          (isManagerAssignStage && managerName
            ? ` · Manager: ${managerName}`
            : "") +
          (isAssignmentStage && adjusterName
            ? ` · Adjuster: ${adjusterName}`
            : ""),
      });

      if (
        prismaStatus === "Completed" &&
        (stage.stage_name === "Claim Receipt & Registration" ||
          stage.stage_name === "Approval Case Registration")
      ) {
        const rd = registrationData;
        const toBool = (v) => v === true || v === "Yes" || v === "yes";
        const classOfBusiness = rd.class_of_business || claim.insurance_type;
        const isMotor = classOfBusiness === "Motor";

        await api.put(`/claims/${claim.id}`, {
          claim_reference: rd.claim_reference || claim.claim_reference,
          claimant_name: rd.insured_name || claim.claimant_name,
          insurance_type: classOfBusiness || claim.insurance_type,
          plate_number: isMotor ? rd.plate_number || null : claim.plate_number,
          originating_office:
            rd.district_branch_name || claim.originating_office,
          date_received:
            rd.notification_received_date || claim.date_received || null,
          ...(stage.stage_name === "Approval Case Registration" && {
            is_subrogation: toBool(rd.is_subrogation),
            is_recovery: toBool(rd.is_recovery),
            is_reinsurance: toBool(rd.is_reinsurance),
          }),
        });
      }

      if (prismaStatus === "Completed") {
        const nextStage = stages
          .filter(
            (s) =>
              Number(s.stage_order) > Number(stage.stage_order) &&
              (!stage.department || s.department === stage.department),
          )
          .sort((a, b) => Number(a.stage_order) - Number(b.stage_order))[0];

        const isFinalStage = !nextStage;
        const claimHasFinalStatus = [
          "Approved",
          "Rejected",
          "Claim_Closed",
        ].includes(claim.status);
        const mappedStatus = statusForCompletedStage(
          stage.stage_name,
          "Claim_Division",
          claim.status,
        );

        const completedByRole = ROLE_LABELS[user.role] || user.role;

        // New Claim Notification Stage 2:
        // Assign the selected Principal of Claim to Stage 3.
        if (isNewClaimPrincipalAssignStage && selectedPrincipalId) {
          const principal = principals.find(
            (p) => p.id === selectedPrincipalId,
          );

          if (!principal) {
            throw new Error("Selected Principal of Claim was not found.");
          }

          const principalName = principal.full_name || principal.email || "";

          if (!nextStage) {
            throw new Error("Next workflow stage was not found.");
          }

          // Update the claim's current owner to the selected Principal.
          await api.put(`/claims/${claim.id}`, {
            workflow_stage: nextStage.stage_name,
            workflow_stage_order: nextStage.stage_order,
            current_owner_id: principal.id,
            current_owner_name: principalName,
            current_department: nextStage.department || stage.department,
            current_approver_role: toCurrentApproverRole(
              nextStage.responsible_role,
            ),
            ...(!claimHasFinalStatus && { status: mappedStatus }),
            ...(claimAmountFromBids != null && {
              claim_amount: claimAmountFromBids,
            }),
          });

          // Assign the next stage to this exact Principal.
          const nextActivity = getActivityForStage(nextStage);

          const principalAssignment = {
            responsible_role: nextStage.responsible_role,
            responsible_user_id: principal.id,
            responsible_user_name: principalName,
            department: nextStage.department,
          };

          if (nextActivity) {
            const nextActivityStatus = toDisplayStatus(nextActivity.status);

            // Preserve completed or skipped history.
            if (
              nextActivityStatus !== "Completed" &&
              nextActivityStatus !== "Skipped"
            ) {
              await api.put(
                `/claim-activities/${nextActivity.id}`,
                principalAssignment,
              );
            }
          } else {
            await api.post("/claim-activities", {
              claim_id: claim.id,
              claim_reference: claim.claim_reference,
              stage_name: nextStage.stage_name,
              stage_order: nextStage.stage_order,
              status: "Pending",
              ...principalAssignment,
            });
          }

          // Notify the selected Principal.
          try {
            await api.post("/notifications", {
              user_id: principal.id,
              claim_id: claim.id,
              claim_reference: claim.claim_reference,
              title: `New Claim Assigned: ${claim.claim_reference}`,
              message: `${actorName} assigned claim ${claim.claim_reference} to you as Principal of Claim. Please review and assign a Claim Adjuster.`,
              type: "approval_required",
            });
          } catch (notificationError) {
            console.error("Principal notification failed:", notificationError);
          }
        }

        // Assignment stages: owner becomes selected principal / adjuster
        if (isAssignmentStage && selectedAdjusterId) {
          const adjuster = adjusters.find((a) => a.id === selectedAdjusterId);
          await api.put(`/claims/${claim.id}`, {
            workflow_stage: nextStage?.stage_name || stage.stage_name,
            workflow_stage_order: nextStage?.stage_order || stage.stage_order,
            assigned_performer_id: selectedAdjusterId,
            assigned_performer_name:
              adjuster?.full_name || adjuster?.email || "",
            assignment_date: new Date().toISOString().slice(0, 10),
            current_owner_id: selectedAdjusterId,
            current_owner_name: adjuster?.full_name || adjuster?.email || "",
            current_department: nextStage?.department || stage.department,
            current_approver_role: "None",
            ...(!claimHasFinalStatus && { status: mappedStatus }),
            ...(claimAmountFromBids != null && {
              claim_amount: claimAmountFromBids,
            }),
          });
        } else if (isPrincipalAssignStage && selectedPrincipalId) {
          const principal = principals.find(
            (p) => p.id === selectedPrincipalId,
          );
          await api.put(`/claims/${claim.id}`, {
            workflow_stage: nextStage?.stage_name || stage.stage_name,
            workflow_stage_order: nextStage?.stage_order || stage.stage_order,
            current_owner_id: selectedPrincipalId,
            current_owner_name: principal?.full_name || principal?.email || "",
            current_department: nextStage?.department || stage.department,
            current_approver_role: "None",
            ...(!claimHasFinalStatus && { status: mappedStatus }),
            ...(claimAmountFromBids != null && {
              claim_amount: claimAmountFromBids,
            }),
          });
        } else if (nextStage) {
          // Normal advance: next owner = next stage's responsible_role (e.g. claim_manager)
          const nextRole = nextStage.responsible_role;
          const nextRoleLabel = ROLE_LABELS[nextRole] || nextRole;

          let nextOwnerId = null;
          let nextOwnerName = null;
          let recipients = [];
          try {
            recipients = await findApproversByRoleAndLocation(nextRole, claim);
            if (recipients[0]) {
              nextOwnerId = recipients[0].id;
              nextOwnerName =
                recipients[0].full_name || recipients[0].email || null;
            }
          } catch {
            recipients = [];
          }

          await api.put(`/claims/${claim.id}`, {
            workflow_stage: nextStage.stage_name,
            workflow_stage_order: nextStage.stage_order,
            current_department:
              nextStage.department || claim.current_department,
            current_owner_id: nextOwnerId,
            current_owner_name: nextOwnerName,
            current_approver_role: toCurrentApproverRole(nextRole),
            ...(!claimHasFinalStatus && { status: mappedStatus }),
            ...(claimAmountFromBids != null && {
              claim_amount: claimAmountFromBids,
            }),
            ...(claimAmountFromPayment != null && {
              claim_amount: claimAmountFromPayment,
            }),
          });

          // Ensure next activity exists
          const already = getActivityForStage(nextStage);
          if (!already) {
            await api.post("/claim-activities", {
              claim_id: claim.id,
              claim_reference: claim.claim_reference,
              stage_name: nextStage.stage_name,
              stage_order: nextStage.stage_order,
              status: "Pending",
              responsible_role: nextRole,
              department: nextStage.department,
              responsible_user_id: nextOwnerId,
              responsible_user_name: nextOwnerName,
            });
          }

          if (recipients.length) {
            await Promise.all(
              recipients.slice(0, 5).map((u) =>
                api.post("/notifications", {
                  user_id: u.id,
                  claim_id: claim.id,
                  claim_reference: claim.claim_reference,
                  title: `New Task: ${nextStage.stage_name}`,
                  message: `${completedByRole} completed "${stage.stage_name}" on claim ${claim.claim_reference}. Action needed as ${nextRoleLabel} on "${nextStage.stage_name}".`,
                  type: "approval_required",
                }),
              ),
            );
          } else {
            toast({
              title: "Stage completed",
              description: `No users found with role ${nextRoleLabel} to assign/notify.`,
            });
          }
        } else {
          const isClosureStage =
            stage.stage_name === "Closure" ||
            stage.stage_name === "Approval Case Closure";
          const toBool = (v) => v === "Yes" || v === true;

          await api.put(`/claims/${claim.id}`, {
            workflow_stage: stage.stage_name,
            workflow_stage_order: stage.stage_order,
            current_owner_id: user.id,
            current_owner_name: actorName,
            current_department: stage.department,
            current_approver_role: "None",
            ...(!claimHasFinalStatus && {
              status: mappedStatus,
              ...(isFinalStage && { closure_date: now }),
            }),
            ...(isClosureStage && {
              is_recovery: toBool(stageData.is_recovery),
              is_subrogation: toBool(stageData.is_subrogation),
              is_reinsurance: toBool(stageData.is_reinsurance),
            }),
            ...(claimAmountFromPayment != null && {
              claim_amount: claimAmountFromPayment,
            }),
          });

          if (claim.submitted_by_id) {
            await api.post("/notifications", {
              user_id: claim.submitted_by_id,
              claim_id: claim.id,
              claim_reference: claim.claim_reference,
              title: "Workflow Complete",
              message: `All workflow stages for claim ${claim.claim_reference} have been completed by ${completedByRole}.`,
              type: "claim_approved",
            });
          }
        }
      }

      toast({
        title: "Activity updated",
        description: `${stage.stage_name} marked as ${uiStatus}.`,
      });
      setActionModal(null);
      setComments("");
      setReviewDate("");
      setSelectedAdjusterId("");
      setSelectedPrincipalId("");
      setselectedManagerId("");
      setCompletionChoice("forward");
      setStageData({});
      await loadData();
      if (onActivityUpdated) onActivityUpdated();
    } catch (e) {
      toast({
        title: "Error",
        description: e.response?.data?.message || "Failed to update activity.",
        variant: "destructive",
      });
    } finally {
      setProcessing(false);
    }
  };

  if (loading) {
    return (
      <Card className="border-0 shadow-sm">
        <CardContent className="p-6 flex justify-center">
          <div className="w-6 h-6 border-4 border-primary/20 border-t-primary rounded-full animate-spin" />
        </CardContent>
      </Card>
    );
  }

  return (
    <>
      <Card className="border-0 shadow-sm">
        <CardHeader className="pb-2 flex flex-row items-center justify-between">
          <CardTitle className="text-sm">Workflow Activity Timeline</CardTitle>
          <Badge
            variant="outline"
            className="text-xs"
            title={getStageDescription(claim.workflow_stage)}
          >
            {getStageLabel(claim.workflow_stage) || "Not Started"}
          </Badge>
        </CardHeader>
        <CardContent>
          <p className="text-xs text-muted-foreground mb-4">
            Full claim flow — all stages visible. Only the current approver can
            act; others see a lock. Stages advance step by step.
          </p>

          {visibleStages.length === 0 ? (
            <p className="text-sm text-muted-foreground text-center py-4">
              No workflow stages configured.
            </p>
          ) : (
            <div className="space-y-0">
              {claim.status === "Rejected" && (
                <div className="mb-3 p-3 rounded-lg bg-red-50 border border-red-100 text-sm text-red-900">
                  <p className="font-medium">Rejected</p>
                  {claim.rejection_date && (
                    <p className="text-xs mt-0.5">
                      Date: {moment(claim.rejection_date).format("DD MMM YYYY")}
                    </p>
                  )}
                  {claim.rejection_reason && (
                    <p className="text-xs mt-1 italic">
                      &quot;{claim.rejection_reason}&quot;
                    </p>
                  )}
                  <p className="text-xs mt-1 text-muted-foreground">
                    Stage history is kept. No Start / Complete / Return.
                  </p>
                </div>
              )}
              {visibleStages.map((stage, i) => {
                const activity = getActivityForStage(stage);
                const status = toDisplayStatus(activity?.status || "Pending");
                const isLast = i === visibleStages.length - 1;
                const myStage = isMyStage(stage, activity);
                const unlocked = canActOnStage(stage);
                const isSkipped = status === "Skipped";
                const escalation = isEscalationStage(stage.stage_name);
                const currentRole = escalation
                  ? currentRoleForActivity(stage, activity)
                  : stage.responsible_role;

                const icon =
                  status === "Completed" ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                  ) : status === "In Progress" ? (
                    <Clock className="w-4 h-4 text-blue-600" />
                  ) : status === "On Hold" ? (
                    <Pause className="w-4 h-4 text-amber-600" />
                  ) : isSkipped ? (
                    <SkipForward className="w-4 h-4 text-slate-400" />
                  ) : (
                    <Circle className="w-4 h-4 text-gray-300" />
                  );

                const bgColor =
                  status === "Completed"
                    ? "bg-emerald-50"
                    : status === "In Progress"
                      ? "bg-blue-50"
                      : status === "On Hold"
                        ? "bg-amber-50"
                        : isSkipped
                          ? "bg-slate-50"
                          : "bg-gray-50";

                return (
                  <div
                    key={stage.id || stage.stage_name}
                    className={`flex gap-3 pb-3 relative ${myStage && unlocked ? "ring-1 ring-blue-200 rounded-lg p-2 -m-1" : ""} ${isSkipped ? "opacity-60" : ""}`}
                  >
                    {!isLast && (
                      <div
                        className={`absolute left-[15px] top-8 bottom-0 w-0.5 ${status === "Completed" ? "bg-emerald-200" : "bg-border"}`}
                      />
                    )}
                    <div
                      className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 ${bgColor}`}
                    >
                      {icon}
                    </div>
                    <div className="flex-1 min-w-0 pb-2">
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span
                            className={`text-sm font-medium ${isSkipped ? "line-through decoration-1" : ""}`}
                            title={getStageDescription(stage.stage_name)}
                          >
                            {getStageLabel(stage.stage_name)}
                          </span>
                          <Badge
                            className={`text-[10px] ${ACTIVITY_STATUS_COLORS[status] || ""}`}
                          >
                            {status}
                          </Badge>
                          {myStage && (
                            <Badge className="text-[10px] bg-blue-100 text-blue-700">
                              Your Role
                            </Badge>
                          )}
                          {escalation && status === "In Progress" && (
                            <Badge className="text-[10px] bg-purple-100 text-purple-700">
                              Awaiting:{" "}
                              {ROLE_LABELS[currentRole] || currentRole}
                            </Badge>
                          )}
                          {!unlocked &&
                            myStage &&
                            status !== "Completed" &&
                            status !== "Skipped" && (
                              <Badge className="text-[10px] bg-amber-100 text-amber-800">
                                Waiting previous stage
                              </Badge>
                            )}
                        </div>

                        {status !== "Completed" && status !== "Skipped" && (
                          <div className="flex gap-1">
                            {!isTerminal && myStage && unlocked ? (
                              <>
                                {status === "Pending" && (
                                  <Button
                                    size="sm"
                                    variant="ghost"
                                    className="h-7 px-2 text-xs"
                                    onClick={() =>
                                      openActionModal(
                                        stage,
                                        activity,
                                        "In Progress",
                                      )
                                    }
                                  >
                                    <Play className="w-3 h-3 mr-1" /> Start
                                  </Button>
                                )}
                                {(status === "In Progress" ||
                                  status === "On Hold") && (
                                  <Button
                                    size="sm"
                                    variant="ghost"
                                    className="h-7 px-2 text-xs text-emerald-700 hover:text-emerald-800"
                                    onClick={() =>
                                      openActionModal(
                                        stage,
                                        activity,
                                        "Completed",
                                      )
                                    }
                                  >
                                    <CheckCircle2 className="w-3 h-3 mr-1" />{" "}
                                    Complete
                                  </Button>
                                )}
                                {status !== "On Hold" && (
                                  <Button
                                    size="sm"
                                    variant="ghost"
                                    className="h-7 px-2 text-xs"
                                    onClick={() =>
                                      openActionModal(
                                        stage,
                                        activity,
                                        "On Hold",
                                      )
                                    }
                                  >
                                    <Pause className="w-3 h-3 mr-1" /> Hold
                                  </Button>
                                )}
                                {earlierStagesFor(stage).length > 0 && (
                                  <Button
                                    size="sm"
                                    variant="ghost"
                                    className="h-7 px-2 text-xs text-orange-700 hover:text-orange-800"
                                    onClick={() => openReturnModal(stage)}
                                  >
                                    <RotateCcw className="w-3 h-3 mr-1" />{" "}
                                    Return
                                  </Button>
                                )}
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  className={`h-7 px-2 text-xs ${
                                    activity?.delay_reason
                                      ? "text-red-700 hover:text-red-800"
                                      : "text-blue-700 hover:text-blue-800"
                                  }`}
                                  onClick={() => openDelayReason(activity)}
                                >
                                  <MessageSquare className="w-3 h-3 mr-1" />
                                  {activity?.delay_reason
                                    ? "View Delay Reason"
                                    : "Delay Reason"}
                                </Button>
                              </>
                            ) : (
                              <span className="flex items-center gap-1 text-[10px] text-muted-foreground">
                                <Lock className="w-3 h-3" />{" "}
                                {ROLE_LABELS[currentRole] || currentRole}
                              </span>
                            )}
                          </div>
                        )}
                      </div>

                      <div className="flex items-center gap-3 mt-1 text-[10px] text-muted-foreground flex-wrap">
                        <span className="flex items-center gap-1">
                          <User className="w-3 h-3" />{" "}
                          {ROLE_LABELS[stage.responsible_role] ||
                            stage.responsible_role}
                          {escalation &&
                            ` → ${getEscalationChain(stage.stage_name)
                              .map((r) => ROLE_LABELS[r] || r)
                              .join(" → ")}`}
                        </span>
                        <span className="flex items-center gap-1">
                          <Building2 className="w-3 h-3" />{" "}
                          {stage.department
                            ? stage.department.replace(/_/g, " ")
                            : "—"}
                        </span>
                        {activity?.responsible_user_name && (
                          <span>
                            · {showPersonName(activity.responsible_user_name)}
                          </span>
                        )}
                        {activity?.started_at && (
                          <span>
                            · Started:{" "}
                            {moment(activity.started_at).format(
                              "DD MMM, HH:mm",
                            )}
                          </span>
                        )}
                        {activity?.completed_at && (
                          <span>
                            · Done:{" "}
                            {moment(activity.completed_at).format(
                              "DD MMM, HH:mm",
                            )}
                          </span>
                        )}
                      </div>

                      {isAdjusterAssignStage(stage.stage_name) &&
                        activity?.registration_data?.assigned_adjuster_name && (
                          <div className="mt-2 p-2 bg-muted/30 rounded-md text-[10px]">
                            <span className="text-muted-foreground">
                              Adjuster:{" "}
                            </span>
                            <span className="font-medium">
                              {
                                activity.registration_data
                                  .assigned_adjuster_name
                              }
                            </span>
                            {activity.registration_data.review_date && (
                              <span className="ml-2">
                                · Review:{" "}
                                {activity.registration_data.review_date}
                              </span>
                            )}
                          </div>
                        )}
                      {(isPrincipalAssignStageName(stage.stage_name) ||
                        isNewClaimPrincipalAssignmentStage(stage, claim)) &&
                        activity?.registration_data
                          ?.principal_of_claim_name && (
                          <div className="mt-2 p-2 bg-muted/30 rounded-md text-[10px]">
                            <span className="text-muted-foreground">
                              Principal of Claim:{" "}
                            </span>
                            <span className="font-medium">
                              {
                                activity.registration_data
                                  .principal_of_claim_name
                              }
                            </span>
                          </div>
                        )}

                      {![
                        "Claim Receipt & Registration",
                        "Approval Case Registration",
                      ].includes(stage.stage_name) &&
                        activity?.registration_data &&
                        Object.keys(activity.registration_data).length > 0 && (
                          <div className="mt-2 flex flex-wrap items-center gap-3">
                            {stageInfoLabel(stage.stage_name) && (
                              <button
                                type="button"
                                className="text-xs text-primary font-medium hover:underline inline-flex items-center gap-1"
                                onClick={() =>
                                  setInfoModal({
                                    stageName: stage.stage_name,
                                    data: activity.registration_data,
                                  })
                                }
                              >
                                <FileText className="w-3.5 h-3.5" />
                                {stageInfoLabel(stage.stage_name)}
                              </button>
                            )}

                            {!isTerminal && (
                              <button
                                type="button"
                                className="text-xs text-amber-700 font-medium hover:underline"
                                onClick={() =>
                                  openEditStageInfo(stage, activity)
                                }
                              >
                                Edit stage data
                              </button>
                            )}
                          </div>
                        )}
                      {escalation && (
                        <StageApprovalHistory
                          approvals={activity?.registration_data?.approvals}
                        />
                      )}

                      <div className="flex items-start justify-between gap-3 mt-1">
                        <div className="min-w-0 flex-1">
                          {activity?.comments && (
                            <div className="mt-2 rounded-md border bg-muted/30 p-3">
                              <div className="flex items-center gap-2 mb-1">
                                <MessageSquare className="w-3.5 h-3.5 text-blue-600" />
                                <span className="text-xs font-semibold">
                                  Stage Comments / Remarks
                                </span>
                              </div>

                              <p className="text-xs text-muted-foreground whitespace-pre-wrap break-words">
                                {activity.comments}
                              </p>
                            </div>
                          )}
                        </div>

                        {activity?.delay_reason && (
                          <Button
                            size="sm"
                            variant="ghost"
                            className="h-7 px-2 text-xs text-red-700 hover:text-red-800 shrink-0"
                            onClick={() => openDelayReason(activity)}
                          >
                            <MessageSquare className="w-3 h-3 mr-1" />
                            View Delay Reason
                          </Button>
                        )}
                      </div>

                      {claim.insurance_type === "Motor" &&
                        isGarageSelectionStage(stage.stage_name) &&
                        (status === "In Progress" || status === "Pending") &&
                        myStage && (
                          <Link
                            to="/garages"
                            className="inline-flex items-center gap-1 mt-2 text-xs text-primary font-medium hover:underline"
                          >
                            <Wrench className="w-3.5 h-3.5" /> Open Garage
                            Tracking
                          </Link>
                        )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>

      <Dialog
        open={!!actionModal}
        onOpenChange={() => {
          setActionModal(null);
          setComments("");
          setReviewDate("");
          setSelectedAdjusterId("");
          setSelectedPrincipalId("");
          setselectedManagerId("");
          setCompletionChoice("forward");
          setStageData({});
        }}
      >
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>
              {actionModal?.newStatus === "Completed"
                ? "Complete"
                : actionModal?.newStatus === "On Hold"
                  ? "Hold"
                  : "Start"}{" "}
              — {getStageLabel(actionModal?.stage?.stage_name)}
            </DialogTitle>
          </DialogHeader>

          <div className="space-y-4">
            <p className="text-sm text-muted-foreground">
              Claim <strong>{claim.claim_reference}</strong> ·{" "}
              {claim.insurance_type} · Stage {actionModal?.stage?.stage_order}
              {isEscalationStage(actionModal?.stage?.stage_name || "") && (
                <>
                  {" "}
                  · Acting as{" "}
                  {ROLE_LABELS[modalCurrentRole] || modalCurrentRole}
                </>
              )}
            </p>

            {isAssignmentStage && (
              <div className="space-y-3 p-3 bg-blue-50/50 rounded-lg border border-blue-100">
                <div className="flex items-center gap-2 text-sm font-medium">
                  <FileText className="w-4 h-4 text-blue-600" /> Assignment
                  Details
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <Label className="text-xs">Review Date</Label>
                    <Input
                      type="date"
                      value={reviewDate}
                      onChange={(e) => setReviewDate(e.target.value)}
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs">
                      Claim Adjuster <span className="text-red-500">*</span>
                    </Label>
                    <Select
                      value={selectedAdjusterId}
                      onValueChange={setSelectedAdjusterId}
                    >
                      <SelectTrigger>
                        <SelectValue placeholder="Select claim adjuster..." />
                      </SelectTrigger>
                      <SelectContent>
                        {adjusters.length === 0 ? (
                          <SelectItem value="_none" disabled>
                            No claim adjusters found
                          </SelectItem>
                        ) : (
                          adjusters.map((a) => (
                            <SelectItem key={a.id} value={a.id}>
                              {a.full_name || a.email}
                            </SelectItem>
                          ))
                        )}
                      </SelectContent>
                    </Select>
                  </div>
                </div>
              </div>
            )}

            {isPrincipalAssignStage && (
              <div className="space-y-3 p-3 bg-violet-50/50 rounded-lg border border-violet-100">
                <div className="flex items-center gap-2 text-sm font-medium">
                  <User className="w-4 h-4 text-violet-600" /> Principal of
                  Claim
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">Select Principal of Claim</Label>
                  <Select
                    value={selectedPrincipalId}
                    onValueChange={setSelectedPrincipalId}
                  >
                    <SelectTrigger>
                      <SelectValue placeholder="Select principal of claim..." />
                    </SelectTrigger>
                    <SelectContent>
                      {principals.length === 0 ? (
                        <SelectItem value="_none" disabled>
                          No principal officers found
                        </SelectItem>
                      ) : (
                        principals.map((p) => (
                          <SelectItem key={p.id} value={p.id}>
                            {p.full_name || p.email}
                          </SelectItem>
                        ))
                      )}
                    </SelectContent>
                  </Select>
                </div>
              </div>
            )}

            {isManagerAssignStage && (
              <div className="space-y-3 p-3 bg-violet-50/50 rounded-lg border border-violet-100">
                <div className="flex items-center gap-2 text-sm font-medium">
                  <User className="w-4 h-4 text-violet-600" /> Claim Manager
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">
                    Select Manager (GIO or Claim Division)
                  </Label>
                  <Select
                    value={selectedManagerId}
                    onValueChange={setselectedManagerId}
                  >
                    <SelectTrigger>
                      <SelectValue placeholder="Select Manager (GIO or Claim Division..." />
                    </SelectTrigger>
                    <SelectContent>
                      {manager.length === 0 ? (
                        <SelectItem value="_none" disabled>
                          No Managers Found!
                        </SelectItem>
                      ) : (
                        manager.map((p) => (
                          <SelectItem key={p.id} value={p.id}>
                            {p.full_name || p.email}
                            {p.role === "gio_claim_manager"
                              ? " — GIO Claim Manager"
                              : p.role === "claim_manager"
                                ? " — Claim Manager"
                                : p.role
                                  ? ` — ${ROLE_LABELS[p.role] || p.role}`
                                  : ""}
                          </SelectItem>
                        ))
                      )}
                    </SelectContent>
                  </Select>
                </div>
              </div>
            )}

            {actionModal?.stage &&
              STAGE_FIELD_CONFIG[actionModal.stage.stage_name] && (
                <StageRegistrationForm
                  stageName={actionModal.stage.stage_name}
                  value={stageData}
                  onChange={setStageData}
                />
              )}

            {/* Stage Comments / Remarks */}
            <div className="space-y-2 rounded-lg border p-3">
              <div className="flex items-center gap-2">
                <MessageSquare className="w-4 h-4 text-blue-600" />
                <Label className="text-sm font-semibold">
                  Comments / Remarks
                </Label>
              </div>

              <Textarea
                value={comments}
                onChange={(e) => setComments(e.target.value)}
                placeholder={`Enter your comments or remarks for ${actionModal?.stage?.stage_name || "this stage"}...`}
                rows={4}
                className="resize-y"
              />

              <p className="text-xs text-muted-foreground">
                Add observations, recommendations, explanations, or instructions
                related to this workflow stage.
              </p>
            </div>

            {showTierChoice && (
              <div className="space-y-2 p-3 bg-amber-50/50 rounded-lg border border-amber-100">
                <Label className="text-xs font-medium">
                  How should this claim be handled?
                </Label>
                <div className="grid grid-cols-1 gap-2">
                  <button
                    type="button"
                    onClick={() => setCompletionChoice("finalize")}
                    className={`flex items-start gap-2 p-3 rounded-lg border text-left transition-all ${
                      completionChoice === "finalize"
                        ? "border-emerald-500 bg-emerald-50 ring-1 ring-emerald-300"
                        : "border-border hover:bg-muted/50"
                    }`}
                  >
                    <Flag className="w-4 h-4 mt-0.5 text-emerald-600 shrink-0" />
                    <div>
                      <p className="text-sm font-medium">Approve & Finalize</p>
                      <p className="text-xs text-muted-foreground">
                        No further sign-off needed — claim advances to the next
                        business stage.
                      </p>
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => setCompletionChoice("forward")}
                    className={`flex items-start gap-2 p-3 rounded-lg border text-left transition-all ${
                      completionChoice === "forward"
                        ? "border-blue-500 bg-blue-50 ring-1 ring-blue-300"
                        : "border-border hover:bg-muted/50"
                    }`}
                  >
                    <ArrowUpRight className="w-4 h-4 mt-0.5 text-blue-600 shrink-0" />
                    <div>
                      <p className="text-sm font-medium">
                        Forward to{" "}
                        {nextRole
                          ? ROLE_LABELS[nextRole] || nextRole
                          : "next level"}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        This stage stays open, awaiting sign-off from the next
                        level.
                      </p>
                    </div>
                  </button>
                </div>
              </div>
            )}

            {actionModal?.stage &&
              claim.insurance_type === "Motor" &&
              isGarageSelectionStage(actionModal.stage.stage_name) && (
                <div className="p-3 rounded-lg bg-blue-50 border border-blue-100 text-sm space-y-2">
                  <p>
                    Use Garage Tracking to review tenders and select the garage
                    for this claim.
                  </p>
                  <Link
                    to="/garages"
                    className="inline-flex items-center gap-1 text-primary font-medium hover:underline"
                  >
                    <Wrench className="w-4 h-4" /> Go to Garages
                  </Link>
                </div>
              )}
          </div>

          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => {
                setActionModal(null);
                setComments("");
                setReviewDate("");
                setSelectedAdjusterId("");
                setSelectedPrincipalId("");
                setselectedManagerId("");
                setCompletionChoice("forward");
                setStageData({});
              }}
            >
              Cancel
            </Button>
            <Button onClick={handleAction} disabled={processing}>
              {processing
                ? "Processing..."
                : showTierChoice && completionChoice === "forward"
                  ? "Confirm Forward"
                  : `Confirm ${actionModal?.newStatus}`}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={returnModalOpen}
        onOpenChange={() => {
          setReturnModalOpen(false);
          setReturningStage(null);
          setReturnTargetOrder("");
          setReturnComments("");
        }}
      >
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>
              Return Claim — {getStageLabel(returningStage?.stage_name)}
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <p className="text-sm text-muted-foreground">
              Claim <strong>{claim.claim_reference}</strong> will be sent back
              for correction. Every stage between your choice and this one will
              need to be redone.
            </p>
            <div className="space-y-1.5">
              <Label className="text-xs">
                Return to which stage? <span className="text-red-500">*</span>
              </Label>
              <Select
                value={returnTargetOrder}
                onValueChange={setReturnTargetOrder}
              >
                <SelectTrigger>
                  <SelectValue placeholder="Select an earlier stage..." />
                </SelectTrigger>
                <SelectContent>
                  {returningStage &&
                    earlierStagesFor(returningStage).map((s) => (
                      <SelectItem key={s.id} value={String(s.stage_order)}>
                        {getStageLabel(s.stage_name)} ·{" "}
                        {ROLE_LABELS[s.responsible_role] || s.responsible_role}
                      </SelectItem>
                    ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">
                Reason for return <span className="text-red-500">*</span>
              </Label>
              <Textarea
                value={returnComments}
                onChange={(e) => setReturnComments(e.target.value)}
                rows={3}
                placeholder="What needs to be corrected..."
              />
            </div>
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => {
                setReturnModalOpen(false);
                setReturningStage(null);
                setReturnTargetOrder("");
                setReturnComments("");
              }}
            >
              Cancel
            </Button>
            <Button
              onClick={handleReturnConfirm}
              disabled={returnProcessing}
              className="bg-orange-600 hover:bg-orange-700"
            >
              {returnProcessing ? "Returning..." : "Confirm Return"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog
        open={!!infoModal}
        onOpenChange={(open) => {
          if (!open) setInfoModal(null);
        }}
      >
        <DialogContent className="max-w-md max-h-[80vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>
              {infoModal ? getStageLabel(infoModal.stageName) : "Stage info"}
            </DialogTitle>
          </DialogHeader>
          <div className="pt-1">
            {infoModal && (
              <StageDataSummary
                stageName={infoModal.stageName}
                data={infoModal.data}
              />
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setInfoModal(null)}>
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog
        open={!!editInfoModal}
        onOpenChange={(open) => {
          if (!open) {
            setEditInfoModal(null);
            setEditStageData({});
          }
        }}
      >
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>
              Edit —{" "}
              {editInfoModal
                ? getStageLabel(editInfoModal.stage.stage_name)
                : "Stage"}
            </DialogTitle>
          </DialogHeader>

          <p className="text-sm text-muted-foreground">
            Claim <strong>{claim.claim_reference}</strong>. Saving updates this
            stage; payment / work-order amounts also update claim amount on
            details.
          </p>

          {editInfoModal?.stage && (
            <StageRegistrationForm
              stageName={editInfoModal.stage.stage_name}
              value={editStageData}
              onChange={setEditStageData}
            />
          )}

          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => {
                setEditInfoModal(null);
                setEditStageData({});
              }}
            >
              Cancel
            </Button>
            <Button onClick={handleSaveStageEdit} disabled={editSaving}>
              {editSaving ? "Saving..." : "Save stage data"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={delayReasonOpen}
        onOpenChange={(open) => {
          setDelayReasonOpen(open);
          if (!open) {
            setDelayReasonActivity(null);
            setDelayReasonText("");
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="text-red-700">
              {delayReasonActivity?.delay_reason
                ? "Delay Reason Details"
                : "Enter Delay Reason"}
            </DialogTitle>
          </DialogHeader>

          {delayReasonActivity && (
            <div className="space-y-4">
              <div className="rounded-lg bg-muted p-3">
                <p className="text-xs text-muted-foreground">Workflow Stage</p>
                <p className="text-sm font-semibold">
                  {delayReasonActivity.stage_name?.replace(/_/g, " ")}
                </p>
              </div>

              {delayReasonActivity.delay_reason ? (
                <div className="rounded-lg border border-red-200 bg-red-50 p-4 space-y-2">
                  <p className="text-sm font-semibold text-red-700">
                    Delay Reason
                  </p>
                  <p className="text-sm text-red-700 whitespace-pre-wrap break-words">
                    {delayReasonActivity.delay_reason}
                  </p>

                  <div className="border-t border-red-200 pt-3">
                    <p className="text-sm font-bold text-red-700">
                      Delay Duration
                    </p>
                    <p className="text-lg font-bold text-red-700">
                      {getDelayDays(delayReasonActivity)}{" "}
                      {getDelayDays(delayReasonActivity) === 1 ? "day" : "days"}
                    </p>
                    <p className="text-xs text-red-600">
                      {delayReasonActivity.completed_at
                        ? "Stage Completed"
                        : "Delay Ongoing"}
                    </p>
                  </div>
                </div>
              ) : (
                <div className="space-y-2">
                  <Label>Delay Reason</Label>
                  <Textarea
                    placeholder="Explain why this workflow stage is delayed..."
                    value={delayReasonText}
                    onChange={(e) => setDelayReasonText(e.target.value)}
                    rows={5}
                  />
                </div>
              )}

              {delayReasonActivity.delay_reason_by_name && (
                <p className="text-xs text-muted-foreground">
                  Recorded by: {delayReasonActivity.delay_reason_by_name}
                </p>
              )}

              {delayReasonActivity.delay_reason_at && (
                <p className="text-xs text-muted-foreground">
                  Recorded on:{" "}
                  {new Date(
                    delayReasonActivity.delay_reason_at,
                  ).toLocaleString()}
                </p>
              )}
            </div>
          )}

          <DialogFooter>
            <Button variant="outline" onClick={() => setDelayReasonOpen(false)}>
              Close
            </Button>

            {delayReasonActivity && !delayReasonActivity.delay_reason && (
              <Button
                disabled={!delayReasonText.trim() || delayReasonSaving}
                onClick={handleSaveDelayReason}
              >
                {delayReasonSaving ? "Saving..." : "Save Delay Reason"}
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
