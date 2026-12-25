import React, { useEffect, useRef, useState } from "react";
import { Platform, Pressable, Text, View } from "react-native";
import type { Engine } from "../../lib/engine";
import { previewRecentSms, type SmsScanResult } from "../../lib/smsImport";
import * as rest from "../../lib/restClient";
import type { SmsCandidate, SmsInboxMessage } from "../../lib/restClient";
import { Chips, DateField, Field, PrimaryButton, type Ctx } from "../glass/primitives";
import { WebSpinner } from "../web/WebSpinner";
import { formatAccountLabel } from "../../lib/format";
import {
  clearSmsPendingReview,
  consumeAndroidCompletedReviews,
  consumeIosShortcutMessages,
  getIosShortcutJobIds,
  getSmsBackgroundJobs,
  getSmsPendingReview,
  removeSmsBackgroundJob,
  saveSmsLastTimestamp,
  saveSmsPendingReview,
} from "../../lib/smsBackgroundState";
import { TYPOGRAPHY } from "../../theme/glass";

export const SMS_CREATE_ACCOUNT = "__create_sms_account__";

export const lastFour = (value?: string | null) => (value || "").replace(/\D/g, "").slice(-4);

const sameInstitution = (a?: string | null, b?: string | null) => {
  if (!a || !b) return true;
  const left = a.toLowerCase().replace(/[^a-z0-9]/g, "");
  const right = b.toLowerCase().replace(/[^a-z0-9]/g, "");
  return left.includes(right) || right.includes(left);
};

export const smsAccountLabel = (
  account: { id: string; name: string; currency: string; accountMask?: string | null },
  allAccounts: Array<{ id: string; name: string; currency: string; accountMask?: string | null }> = [],
) => formatAccountLabel(account, allAccounts);

export const smsAccountMatches = (
  candidate: SmsCandidate,
  accounts: Array<{ id: string; type: string; currency: string; accountMask?: string | null; institutionName?: string | null }>,
) => {
  const suffix = lastFour(candidate.account_mask);
  const expectedType = candidate.instrument_type || "bank";
  return accounts.filter((account) => {
    const typeMatches = expectedType === "credit" ? account.type === "credit" : expectedType === "cash" ? account.type === "cash" : account.type === "bank";
    return !!suffix && account.accountMask === suffix && account.currency === candidate.currency && typeMatches && sameInstitution(account.institutionName, candidate.institution_name);
  });
};

export const suggestedSmsAccountId = (
  candidate: SmsCandidate,
  accounts: Array<{ id: string; type: string; currency: string; accountMask?: string | null; institutionName?: string | null }>,
) => {
  const suffix = lastFour(candidate.account_mask);
  const matches = smsAccountMatches(candidate, accounts);
  if (matches.length === 1) return matches[0].id;
  if (!suffix || matches.length > 1) return "";
  const expectedType = candidate.instrument_type || "bank";
  const unmaskedPossibilities = accounts.some((account) => {
    const typeMatches = expectedType === "credit" ? account.type === "credit" : expectedType === "cash" ? account.type === "cash" : account.type === "bank";
    return typeMatches && account.currency === candidate.currency && !account.accountMask && sameInstitution(account.institutionName, candidate.institution_name);
  });
  return unmaskedPossibilities ? "" : SMS_CREATE_ACCOUNT;
};

export type ReviewableSmsCandidate = SmsCandidate & {
  selected: boolean;
  account_id: string;
  amountText?: string;
  commit_error?: string;
};

export function useSmsImportFlow(E: Engine) {
  const [smsBusy, setSmsBusy] = useState(false);
  const [smsMessage, setSmsMessage] = useState("");
  const [smsCandidates, setSmsCandidates] = useState<ReviewableSmsCandidate[]>([]);
  const [smsScanSummary, setSmsScanSummary] = useState("");
  const [retryableJobId, setRetryableJobId] = useState<string | null>(null);
  const [olderBeforeTimestamp, setOlderBeforeTimestamp] = useState<number | null>(null);
  const pollAbortRef = useRef<AbortController | null>(null);
  const pendingSummaryRef = useRef<{ jobId: string; scanned: number; duplicates: number; ignored: number; retryable?: number; errors?: string[] } | null>(null);

  const formatScanProgress = (processed: number, total: number, backgroundNotificationsAvailable?: boolean) =>
    processed > 0
      ? `Parsing messages ${processed} of ${total}… You can safely leave the app.`
      : backgroundNotificationsAvailable
      ? "The scan is queued. You can leave the app; background workers will notify you when it finishes."
      : "The scan is queued. You can leave the app and reopen it anytime to view results.";

  const applyPreviewResult = (result: SmsScanResult, jobId = "pending") => {
    pendingSummaryRef.current = {
      jobId,
      scanned: result.scanned,
      duplicates: result.duplicates,
      ignored: result.ignored,
      retryable: result.retryable,
      errors: result.errors,
    };
    const isRealUuid = /^[0-9a-f-]{36}$/i.test(jobId);
    setRetryableJobId(result.retryable && isRealUuid ? jobId : null);
    setOlderBeforeTimestamp(result.hasMore && result.nextBeforeTimestamp ? result.nextBeforeTimestamp : null);
    setSmsCandidates(
      result.candidates.map((candidate) => {
        const suffix = lastFour(candidate.account_mask);
        const normalized = { ...candidate, account_mask: suffix || undefined };
        return {
          ...normalized,
          selected: true,
          account_id: suggestedSmsAccountId(normalized, E.accounts),
          amountText: String(normalized.amount),
          commit_error: undefined,
        };
      }),
    );
    const rawInfo = result.scannedRaw && result.scannedRaw > result.scanned ? ` (${result.scannedRaw} inbox checked)` : "";
    setSmsScanSummary(`${result.scanned} matched${rawInfo} · ${result.duplicates} already imported · ${result.ignored} ignored${result.retryable ? ` · ${result.retryable} routed to retry/review` : ""}`);
    setSmsMessage(
      result.retryable
        ? `${result.errors?.[0] || "Some messages could not be parsed right now."} Tap Retry failed messages or start a new scan.`
        : result.candidates.length
        ? "Review each account match. A unique last-four match is selected automatically; missing matches with a suffix create a masked account on import."
        : result.hasMore
        ? "No new transaction candidates in this page. Tap Scan older SMS to check earlier messages."
        : "No new transaction candidates were found.",
    );
  };

  const isSignedIn = E.profileLoaded && Boolean(E.profile?.fullName);

  useEffect(() => {
    if (!isSignedIn) {
      setSmsCandidates([]);
      setSmsMessage("");
      setSmsScanSummary("");
      setRetryableJobId(null);
      setOlderBeforeTimestamp(null);
      return;
    }
    let cancelled = false;
    const controller = new AbortController();
    pollAbortRef.current = controller;

    void (async () => {
      const nativeCompleted = await consumeAndroidCompletedReviews();
      const latestCompleted = nativeCompleted[nativeCompleted.length - 1];
      if (!cancelled && latestCompleted) {
        await Promise.all(nativeCompleted.map((entry) => removeSmsBackgroundJob(entry.jobId)));
        if (latestCompleted.result && typeof latestCompleted.result === "object" && "candidates" in latestCompleted.result) {
          const preview = latestCompleted.result as rest.SmsPreview;
          if (preview.candidates.length) {
            await saveSmsPendingReview({ jobId: latestCompleted.jobId, result: preview });
          }
          applyPreviewResult(preview, latestCompleted.jobId);
          return;
        }
        if (latestCompleted.status === "failed") {
          setSmsMessage(latestCompleted.error || "SMS preview failed. Please try again.");
          return;
        }
      }

      const pending = await getSmsPendingReview();
      if (!cancelled && pending?.result && typeof pending.result === "object" && "candidates" in pending.result) {
        applyPreviewResult(pending.result as rest.SmsPreview, pending.jobId);
        return;
      }
      if (!E.cloud) return;

      const offlineShortcuts = await consumeIosShortcutMessages<SmsInboxMessage>();
      if (!cancelled && offlineShortcuts.length) {
        setSmsBusy(true);
        try {
          const result = await rest.apiPreviewSms(
            offlineShortcuts,
            (processed, total) => { if (!cancelled) setSmsMessage(formatScanProgress(processed, total, true)); },
            undefined,
            controller.signal,
          );
          if (!cancelled) {
            if (result.candidates.length) await saveSmsPendingReview({ jobId: "ios-shortcut", result });
            applyPreviewResult(result, "ios-shortcut");
            return;
          }
        } catch (error: any) {
          if (!cancelled && error?.name !== "AbortError") setSmsMessage(error?.message || "Could not sync Apple Shortcut SMS.");
        } finally {
          if (!cancelled) setSmsBusy(false);
        }
      }

      const [jobs, shortcutJobIds] = await Promise.all([getSmsBackgroundJobs(), getIosShortcutJobIds()]);
      let latestJobId = shortcutJobIds[shortcutJobIds.length - 1] || jobs[jobs.length - 1]?.jobId;
      if (!latestJobId) {
        try {
          const latest = await rest.apiGetLatestSmsPreview();
          if (cancelled) return;
          if (latest.last_processed_timestamp) await saveSmsLastTimestamp(latest.last_processed_timestamp);
          if (latest.status === "completed" && latest.result?.candidates?.length) {
            await saveSmsPendingReview({ jobId: latest.job_id || "persisted", result: latest.result });
            applyPreviewResult(latest.result, latest.job_id || "persisted");
            return;
          }
          if ((latest.status === "queued" || latest.status === "running") && latest.job_id) {
            latestJobId = latest.job_id;
          }
        } catch {
          return;
        }
      }
      if (!latestJobId || cancelled) return;
      try {
        const state = await rest.apiGetSmsPreviewJob(latestJobId);
        if (cancelled) return;
        if (state.status === "failed") {
          await removeSmsBackgroundJob(latestJobId);
          setSmsMessage(state.error || "SMS preview failed. Please try again.");
          return;
        }
        if (state.status === "completed" && state.result) {
          await removeSmsBackgroundJob(latestJobId);
          if (state.result.candidates.length) {
            await saveSmsPendingReview({ jobId: latestJobId, result: state.result });
          }
          applyPreviewResult(state.result, latestJobId);
          return;
        }
        setSmsBusy(true);
        setSmsMessage(formatScanProgress(state.processed, state.total, true));
        const result = await rest.apiWaitForSmsPreview(
          latestJobId,
          state.total,
          (processed, total) => { if (!cancelled) setSmsMessage(formatScanProgress(processed, total, true)); },
          controller.signal,
        );
        if (cancelled) return;
        await removeSmsBackgroundJob(latestJobId);
        if (result.candidates.length) await saveSmsPendingReview({ jobId: latestJobId, result });
        applyPreviewResult(result, latestJobId);
      } catch (error: any) {
        if (cancelled || error?.name === "AbortError") return;
        if ([400, 401, 403, 404].includes(error?.status)) {
          await removeSmsBackgroundJob(latestJobId);
        } else {
          setSmsMessage(error?.message || "Could not resume SMS scan.");
        }
      } finally {
        if (!cancelled) setSmsBusy(false);
      }
    })();

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [isSignedIn, E.cloud]);

  const runAndroidScan = async (beforeTimestamp?: number) => {
    pollAbortRef.current?.abort();
    const controller = new AbortController();
    pollAbortRef.current = controller;
    setSmsBusy(true);
    setSmsMessage("");
    try {
      await clearSmsPendingReview();
      const result = await previewRecentSms(
        (processed, total, backgroundNotificationsAvailable) => {
          setSmsMessage(formatScanProgress(processed, total, backgroundNotificationsAvailable));
        },
        controller.signal,
        beforeTimestamp ? { beforeTimestamp } : undefined,
      );
      applyPreviewResult(result);
    } catch (error: any) {
      if (error?.name !== "AbortError") setSmsMessage(error?.message || "Could not import SMS messages.");
    } finally {
      setSmsBusy(false);
    }
  };

  const syncSms = () => runAndroidScan();
  const scanOlderSms = () => (olderBeforeTimestamp ? runAndroidScan(olderBeforeTimestamp) : Promise.resolve());

  const retryFailedJob = async () => {
    if (!retryableJobId || !E.cloud) return;
    pollAbortRef.current?.abort();
    const controller = new AbortController();
    pollAbortRef.current = controller;
    setSmsBusy(true);
    setSmsMessage("Re-queuing failed SMS messages…");
    try {
      const started = await rest.apiRetrySmsPreviewJob(retryableJobId);
      const total = pendingSummaryRef.current?.scanned || 1;
      const result = await rest.apiWaitForSmsPreview(
        started.job_id,
        total,
        (processed, tot) => setSmsMessage(formatScanProgress(processed, tot, false)),
        controller.signal,
      );
      applyPreviewResult(result, started.job_id);
    } catch (error: any) {
      if (error?.name !== "AbortError") setSmsMessage(error?.message || "Could not retry SMS job.");
    } finally {
      setSmsBusy(false);
    }
  };

  const dismissCandidates = async (fingerprints: string[]) => {
    if (!fingerprints.length) return;
    const fpSet = new Set(fingerprints);
    const remaining = smsCandidates.filter((item) => !fpSet.has(item.fingerprint));
    setSmsCandidates(remaining);
    try {
      if (E.cloud) await rest.apiDismissSmsCandidates(fingerprints);
    } catch { /* Keep local UI dismissed; next sync reconciles. */ }
    if (remaining.length) {
      const meta = pendingSummaryRef.current;
      await saveSmsPendingReview({
        jobId: meta?.jobId || "pending",
        result: {
          scanned: meta?.scanned ?? remaining.length,
          duplicates: meta?.duplicates ?? 0,
          ignored: (meta?.ignored ?? 0) + fingerprints.length,
          retryable: meta?.retryable,
          errors: meta?.errors,
          candidates: remaining.map(({ selected: _s, commit_error: _e, amountText: _a, ...c }) => c),
        },
      });
    } else {
      await clearSmsPendingReview();
    }
  };

  const parsePastedSms = async (rawText: string, senderOverride = "MANUAL-SMS", dateOverride = "") => {
    const chunks = rawText
      .split(/\n{2,}/)
      .map((item) => item.trim())
      .filter(Boolean)
      .slice(0, 100);
    if (!chunks.length) {
      setSmsMessage("Paste at least one payment SMS message to parse.");
      return;
    }
    pollAbortRef.current?.abort();
    const controller = new AbortController();
    pollAbortRef.current = controller;
    setSmsBusy(true);
    setSmsMessage("");
    try {
      await clearSmsPendingReview();
      const baseMs = /^\d{4}-\d{2}-\d{2}$/.test(dateOverride)
        ? new Date(`${dateOverride}T12:00:00`).getTime()
        : Date.now();
      const tzOffset = -new Date(baseMs).getTimezoneOffset();
      const cleanSender = senderOverride.trim().slice(0, 200) || "MANUAL-SMS";
      const messages: SmsInboxMessage[] = chunks.map((body, idx) => ({
        id: `pasted-${baseMs}-${idx}`,
        sender: cleanSender,
        body: body.slice(0, 5000),
        timestamp: baseMs - idx * 60000,
        timezone_offset_minutes: tzOffset,
      }));
      let startedId = "pasted";
      const result = await rest.apiPreviewSms(
        messages,
        (processed, total) => {
          setSmsMessage(processed > 0 ? `Parsing messages ${processed} of ${total}…` : "Starting SMS parser…");
        },
        (jobId) => { startedId = jobId; },
        controller.signal,
      );
      applyPreviewResult(result, startedId);
    } catch (error: any) {
      if (error?.name !== "AbortError") setSmsMessage(error?.message || "Could not parse the pasted SMS message.");
    } finally {
      setSmsBusy(false);
    }
  };

  const commitSms = async (accountCreationApproved = false) => {
    const selected = smsCandidates.filter((candidate) => candidate.selected);
    if (!selected.length) {
      setSmsMessage("Select at least one transaction to import.");
      return;
    }
    const valid = selected.every((candidate) => {
      if (!Number.isFinite(candidate.amount) || candidate.amount <= 0 || !/^[A-Z]{3}$/.test(candidate.currency) || !/^\d{4}-\d{2}-\d{2}$/.test(candidate.date) || !candidate.description.trim() || candidate.description.length > 100) return false;
      if (candidate.account_id === SMS_CREATE_ACCOUNT) return lastFour(candidate.account_mask).length === 4 && candidate.amount > 0;
      const account = E.accounts.find((item) => item.id === candidate.account_id);
      return account && account.currency === candidate.currency && account.type === (candidate.instrument_type || "bank") && (!candidate.account_mask || !account.accountMask || account.accountMask === lastFour(candidate.account_mask));
    });
    if (!valid) {
      setSmsMessage("Correct each amount, currency, date, description (<= 100 chars), and account selection before importing.");
      return;
    }
    const accountsToCreate = [...new Set(selected.filter((candidate) => candidate.account_id === SMS_CREATE_ACCOUNT).map((candidate) => {
      const type = candidate.instrument_type === "credit" ? "Credit card" : candidate.instrument_type === "cash" ? "Cash account" : "Bank account";
      return `${type} · ${candidate.institution_name || "account"} · ••${lastFour(candidate.account_mask)} · ${candidate.currency}`;
    }))];
    if (accountsToCreate.length && !accountCreationApproved) {
      const confirmMsg = `If no matching account exists at save time, Finsight will create:\n${accountsToCreate.join("\n")}\n\nOnly last-four digits are stored.`;
      E.openConfirm(
        accountsToCreate.length === 1 ? "Create this account?" : "Create these accounts?",
        confirmMsg,
        [
          { label: "Create & import", tone: "primary", onPress: () => commitSms(true) },
          { label: "Cancel", tone: "neutral", onPress: () => {} },
        ],
      );
      return;
    }
    setSmsBusy(true);
    try {
      const result = await rest.apiCommitSms(
        selected.map(({ selected: _selected, commit_error: _commitError, amountText: _amountText, ...candidate }) => ({
          ...candidate,
          description: candidate.description.trim().slice(0, 100),
          account_id: candidate.account_id === SMS_CREATE_ACCOUNT ? null : candidate.account_id || null,
        })),
      );
      await E.refreshCloud();
      const failed = new Map((result.errors || []).map((item) => [item.fingerprint, item.error]));
      const remaining = smsCandidates
        .filter((item) => !item.selected || failed.has(item.fingerprint))
        .map((item) => ({ ...item, commit_error: failed.get(item.fingerprint) }));
      setSmsCandidates(remaining);
      if (remaining.length) {
        const meta = pendingSummaryRef.current;
        await saveSmsPendingReview({
          jobId: meta?.jobId || "pending",
          result: {
            scanned: meta?.scanned ?? remaining.length,
            duplicates: (meta?.duplicates ?? 0) + Number(result.duplicates || 0),
            ignored: meta?.ignored ?? 0,
            retryable: meta?.retryable,
            errors: meta?.errors,
            candidates: remaining.map(({ selected: _s, commit_error: _e, amountText: _a, ...c }) => c),
          },
        });
      } else {
        await clearSmsPendingReview();
      }
      const created = result.created_accounts?.length ? ` · created ${result.created_accounts.map((account) => account.name).join(", ")}` : "";
      setSmsMessage(
        `${result.imported} imported · ${result.duplicates} already imported${created}.${failed.size ? ` ${failed.size} need account/detail review.` : ""}${remaining.length > failed.size ? ` ${remaining.length - failed.size} left unselected.` : ""}${result.historyWarning ? ` ${result.historyWarning}` : ""}`,
      );
    } catch (error: any) {
      setSmsMessage(error?.message || "Could not save the selected transactions.");
    } finally {
      setSmsBusy(false);
    }
  };

  return {
    smsBusy,
    smsMessage,
    setSmsMessage,
    smsCandidates,
    setSmsCandidates,
    smsScanSummary,
    hasRetryableSms: Boolean(retryableJobId),
    hasMoreOlderSms: Boolean(olderBeforeTimestamp),
    syncSms,
    scanOlderSms,
    retryFailedJob,
    dismissCandidates,
    parsePastedSms,
    commitSms,
  };
}

export function IosShortcutBridgeCard({ ctx }: { ctx: Ctx }) {
  if (Platform.OS !== "ios") return null;
  return (
    <View style={[ctx.s.cat, { borderTopWidth: 1, borderTopColor: ctx.T.divider, marginTop: 10, paddingTop: 10 }]}>
      <Text style={ctx.s.title}>Apple Shortcuts SMS Bridge (iOS 16+)</Text>
      <Text style={[ctx.s.meta, { marginTop: 4, lineHeight: 18 }]}>
        In Apple Shortcuts → Automation → + → Message → Run &ldquo;Log Payment SMS&rdquo; in Finsight. Incoming alerts queue automatically for review here.
      </Text>
    </View>
  );
}

export function SmsReviewList({
  E,
  ctx,
  smsBusy,
  smsMessage,
  smsCandidates,
  setSmsCandidates,
  smsScanSummary,
  hasRetryableSms,
  retryFailedJob,
  hasMoreOlderSms,
  scanOlderSms,
  dismissCandidates,
  commitSms,
}: {
  E: Engine;
  ctx: Ctx;
  smsBusy: boolean;
  smsMessage: string;
  smsCandidates: ReviewableSmsCandidate[];
  setSmsCandidates: React.Dispatch<React.SetStateAction<ReviewableSmsCandidate[]>>;
  smsScanSummary: string;
  hasRetryableSms?: boolean;
  retryFailedJob?: () => Promise<void>;
  hasMoreOlderSms?: boolean;
  scanOlderSms?: () => Promise<void>;
  dismissCandidates?: (fingerprints: string[]) => Promise<void>;
  commitSms: (approved?: boolean) => Promise<void>;
}) {
  const [expandedDetails, setExpandedDetails] = useState<Record<string, boolean>>({});
  return (
    <>
      {smsBusy && (
        <View accessibilityRole="progressbar" style={{ flexDirection: "row", alignItems: "center", gap: 10, marginTop: 10 }}>
          <WebSpinner label="Scanning payment messages" color={ctx.T.primary} />
          <Text style={ctx.s.meta}>{smsMessage || "Filtering and parsing payment alerts…"}</Text>
        </View>
      )}
      {!!smsScanSummary && <Text style={[ctx.s.meta, { marginTop: 10 }]}>{smsScanSummary}</Text>}
      {smsCandidates.map((candidate, index) => {
        const showAdvanced = Boolean(expandedDetails[candidate.fingerprint] || candidate.commit_error || !candidate.account_id);
        return (
        <View key={candidate.fingerprint} style={[ctx.s.cat, { borderTopWidth: 1, borderTopColor: ctx.T.divider, marginTop: 8, paddingTop: 10 }]}>
          <View style={[ctx.s.herotop, { marginBottom: 6 }]}>
            <Pressable
              accessibilityRole="checkbox"
              accessibilityState={{ checked: candidate.selected }}
              style={{ paddingVertical: 6, flex: 1 }}
              onPress={() => setSmsCandidates((items) => items.map((item, i) => (i === index ? { ...item, selected: !item.selected } : item)))}
            >
              <Text style={ctx.s.title}>{candidate.selected ? "☑" : "□"} {candidate.type.toUpperCase()} · {candidate.currency} {candidate.amount}</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              onPress={() => setExpandedDetails((prev) => ({ ...prev, [candidate.fingerprint]: !showAdvanced }))}
              hitSlop={8}
            >
              <Text style={ctx.s.link}>{showAdvanced ? "Less" : "Edit details"}</Text>
            </Pressable>
          </View>
          <Field
            ctx={ctx}
            label={`Description (${candidate.description.length}/100)`}
            value={candidate.description}
            maxLength={100}
            onChangeText={(value) => setSmsCandidates((items) => items.map((item, i) => (i === index ? { ...item, description: value.slice(0, 100) } : item)))}
          />
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
            <View style={{ flex: 1, minWidth: 130 }}>
              <Field
                ctx={ctx}
                label="Amount"
                value={candidate.amountText ?? String(candidate.amount)}
                keyboardType="decimal-pad"
                onChangeText={(value) => setSmsCandidates((items) => items.map((item, i) => (i === index ? { ...item, amountText: value, amount: Number(value) } : item)))}
              />
            </View>
            <View style={{ flex: 1, minWidth: 150 }}>
              <DateField
                ctx={ctx}
                label="Date"
                value={candidate.date}
                onChangeText={(value) => setSmsCandidates((items) => items.map((item, i) => (i === index ? { ...item, date: value } : item)))}
              />
            </View>
          </View>
          <Field ctx={ctx} label="Category" value={candidate.category} onChangeText={(value) => setSmsCandidates((items) => items.map((item, i) => (i === index ? { ...item, category: value } : item)))} />

          {showAdvanced && (
            <>
              <Text style={[ctx.s.meta, { marginBottom: 4 }]}>Transaction type</Text>
              <Chips ctx={ctx} options={["expense", "income"]} value={candidate.type} onChange={(value) => setSmsCandidates((items) => items.map((item, i) => (i === index ? { ...item, type: value as SmsCandidate["type"] } : item)))} />
              <Field
                ctx={ctx}
                label="Currency"
                value={candidate.currency}
                onChangeText={(value) =>
                  setSmsCandidates((items) =>
                    items.map((item, i) => {
                      if (i !== index) return item;
                      const updated = { ...item, currency: value.toUpperCase().slice(0, 3) };
                      return { ...updated, account_id: suggestedSmsAccountId(updated, E.accounts) };
                    }),
                  )
                }
              />
              <Field
                ctx={ctx}
                label="Bank / card issuer"
                value={candidate.institution_name || ""}
                onChangeText={(value) =>
                  setSmsCandidates((items) =>
                    items.map((item, i) => {
                      if (i !== index) return item;
                      const updated = { ...item, institution_name: value.slice(0, 100) };
                      return { ...updated, account_id: suggestedSmsAccountId(updated, E.accounts) };
                    }),
                  )
                }
              />
              <Field
                ctx={ctx}
                label="Account last four digits"
                value={candidate.account_mask || ""}
                onChangeText={(value) =>
                  setSmsCandidates((items) =>
                    items.map((item, i) => {
                      if (i !== index) return item;
                      const updated = { ...item, account_mask: value.replace(/\D/g, "").slice(-4) || undefined };
                      return { ...updated, account_id: suggestedSmsAccountId(updated, E.accounts) };
                    }),
                  )
                }
                keyboardType="number-pad"
                placeholder="4821"
              />
              <Text style={[ctx.s.meta, { marginBottom: 4 }]}>Detected account type</Text>
              <Chips
                ctx={ctx}
                options={["bank", "credit", "cash"]}
                value={candidate.instrument_type || "bank"}
                onChange={(value) =>
                  setSmsCandidates((items) =>
                    items.map((item, i) => {
                      if (i !== index) return item;
                      const updated = { ...item, instrument_type: value as SmsCandidate["instrument_type"] };
                      return { ...updated, account_id: suggestedSmsAccountId(updated, E.accounts) };
                    }),
                  )
                }
              />
            </>
          )}

          <Text style={[ctx.s.meta, { marginBottom: 4 }]}>Save to account</Text>
          {(() => {
            const suffix = lastFour(candidate.account_mask);
            const expectedType = candidate.instrument_type || "bank";
            const choices = E.accounts.filter((account) => {
              const typeMatches = expectedType === "credit" ? account.type === "credit" : expectedType === "cash" ? account.type === "cash" : account.type === "bank";
              return typeMatches && account.currency === candidate.currency && (!suffix || !account.accountMask || account.accountMask === suffix);
            });
            const hasMatchingAccount = smsAccountMatches(candidate, E.accounts).length > 0;
            const createLabel = suffix && !hasMatchingAccount ? `Create ${candidate.instrument_type === "credit" ? "credit card" : candidate.instrument_type === "cash" ? "cash account" : "bank account"} · ${candidate.institution_name || "account"} · ••${suffix} · ${candidate.currency}` : null;
            const labelFor = (acc: (typeof E.accounts)[number]) => smsAccountLabel(acc, E.accounts);
            const options = [...choices.map(labelFor), ...(createLabel ? [createLabel] : [])];
            const selectedAccount = E.accounts.find((account) => account.id === candidate.account_id);
            const selectedLabel = candidate.account_id === SMS_CREATE_ACCOUNT ? createLabel || "" : selectedAccount ? labelFor(selectedAccount) : "";
            return (
              <>
                <Chips
                  ctx={ctx}
                  options={options}
                  value={selectedLabel}
                  onChange={(label) => {
                    const account = choices.find((item) => labelFor(item) === label);
                    setSmsCandidates((items) =>
                      items.map((item, i) => (i === index ? { ...item, account_id: account?.id || (label === createLabel ? SMS_CREATE_ACCOUNT : "") } : item)),
                    );
                  }}
                />
                {candidate.account_id === SMS_CREATE_ACCOUNT && (
                  <Text style={[ctx.s.meta, { marginTop: 2 }]}>This masked account will be created when you import.</Text>
                )}
                {!suffix && !options.length && (
                  <Text style={ctx.s.meta}>No last-four code detected. Select an existing account with the same currency.</Text>
                )}
              </>
            );
          })()}
          {dismissCandidates && (
            <Pressable accessibilityRole="button" style={{ alignSelf: "flex-start", paddingVertical: 6 }} onPress={() => { void dismissCandidates([candidate.fingerprint]); }}>
              <Text style={{ ...TYPOGRAPHY.labelSm, color: ctx.T.outline }}>Ignore this SMS</Text>
            </Pressable>
          )}
          {!!candidate.commit_error && <Text accessibilityRole="alert" style={[ctx.s.help, { color: ctx.T.error }]}>{candidate.commit_error}</Text>}
        </View>
        );
      })}
      {!!smsCandidates.length && (
        <View style={{ marginTop: 10 }}>
          <PrimaryButton
            ctx={ctx}
            label={smsBusy ? "Saving…" : `Import selected (${smsCandidates.filter((item) => item.selected).length})`}
            onPress={() => { void commitSms(); }}
            disabled={smsBusy || !E.cloud}
          />
          {dismissCandidates && (
            <Pressable accessibilityRole="button" style={[ctx.s.ghostBtn, { marginTop: 8 }]} onPress={() => { void dismissCandidates(smsCandidates.map((item) => item.fingerprint)); }}>
              <Text style={{ ...TYPOGRAPHY.labelSm, color: ctx.T.onSurfaceVariant }}>Dismiss all</Text>
            </Pressable>
          )}
        </View>
      )}
      {!!smsMessage && !smsBusy && <Text accessibilityLiveRegion="polite" style={[ctx.s.help, { marginTop: 8 }]}>{smsMessage}</Text>}
      {hasRetryableSms && retryFailedJob && !smsBusy && (
        <Pressable accessibilityRole="button" style={[ctx.s.ghostBtn, { marginTop: 8 }]} onPress={() => { void retryFailedJob(); }}>
          <Text style={{ ...TYPOGRAPHY.labelSm, color: ctx.T.link }}>Retry failed messages</Text>
        </Pressable>
      )}
      {hasMoreOlderSms && scanOlderSms && !smsBusy && (
        <Pressable accessibilityRole="button" style={[ctx.s.ghostBtn, { marginTop: 8 }]} onPress={() => { void scanOlderSms(); }}>
          <Text style={{ ...TYPOGRAPHY.labelSm, color: ctx.T.link }}>Scan older SMS</Text>
        </Pressable>
      )}
    </>
  );
}
