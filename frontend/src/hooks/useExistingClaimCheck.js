import { useState } from "react";
import {
  checkExistingClaim,
  findClaimsByClaimNumber,
} from "@/lib/claimRegistration";

export function useExistingClaimCheck() {
  const [existingClaim, setExistingClaim] = useState(null);
  const [checking, setChecking] = useState(false);

  const check = async (reference) => {
    if (!reference || reference.trim().length < 3) {
      setExistingClaim(null);
      return;
    }

    setChecking(true);

    try {
      const found = await checkExistingClaim(reference);
      setExistingClaim(found);
      return found;
    } catch {
      setExistingClaim(null);
      return null;
    } finally {
      setChecking(false);
    }
  };

  const checkClaimNumber = async (claimNumber) => {
    const number = (claimNumber || "").trim();

    if (!number) {
      setExistingClaim(null);
      return null;
    }

    setChecking(true);

    try {
      const claims = await findClaimsByClaimNumber(number);

      const found =
        claims.find(
          (claim) =>
            claim.claim_number?.trim().toLowerCase() === number.toLowerCase(),
        ) || null;

      setExistingClaim(found);
      return found;
    } catch (error) {
      setExistingClaim(null);
      throw error;
    } finally {
      setChecking(false);
    }
  };

  return {
    existingClaim,
    checking,
    check,
    checkClaimNumber,
    clear: () => setExistingClaim(null),
  };
}
