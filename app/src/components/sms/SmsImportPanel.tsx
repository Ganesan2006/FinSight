import React, { useEffect, useState } from "react";
import { Alert, Platform, Pressable, Text, View } from "react-native";
import type { Engine } from "../../lib/engine";
import { previewRecentSms } from "../../lib/smsImport";
import * as rest from "../../lib/restClient";
import type { SmsCandidate, SmsInboxMessage } from "../../lib/restClient";
import { Chips, Field, PrimaryButton, type Ctx } from "../glass/primitives";
import { WebSpinner } from "../web/WebSpinner";
import { clearSmsPendingReview, getSmsPendingReview } from "../../lib/smsBackgroundState";

export const SMS_CREATE_ACCOUNT = "__create_sms_account__";

export const lastFour = (value?: string | null) => (value || "").replace(/\D/g, "").slice(-4);

const sameInstitution = (a?: string | null, b?: string | null) => {
  if (!a || !b) return true;
  const left = a.toLowerCase().replace(/[^a-z0-9]/g, "");
  const right = b.toLowerCase().replace(/[^a-z0-9]/g, "");
  return left.includes(right) || right.includes(left);
};

export const smsAccountLabel = (account: { id: string; name: string; currency: string; accountMask?: string | null }) =>
  `${account.name} · ${account.currency}${account.accountMask ? ` · ••${account.accountMask}` : ""} · ${account.id.slice(0, 6)}`;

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
  commit_error?: string;
};

export function useSmsImportFlow(E: Engine) {
  const [smsBusy, setSmsBusy] = useState(false);
  const [smsMessage, setSmsMessage] = useState("");
  const [smsCandidates, setSmsCandidates] = useState<ReviewableSmsCandidate[]>([]);
  const [smsScanSummary, setSmsScanSummary] = useState("");

  const applyPreviewResult = (result: rest.SmsPreview) => {
    setSmsCandidates(
      result.candidates.map((candidate) => {
        const suffix = lastFour(candidate.account_mask);
        const normalized = { ...candidate, account_mask: suffix || undefined };
        return {
          ...normalized,
          selected: true,
          account_id: suggestedSmsAccountId(normalized, E.accounts),
          commit_error: undefined,
        };
      }),
    );
    setSmsScanSummary(`${result.scanned} scanned · ${result.duplicates} already imported · ${result.ignored} ignored${result.retryable ? ` · ${result.retryable} need retry` : ""}`);
    setSmsMessage(
      result.retryable
        ? `${result.errors?.[0] || "Some messages could not be parsed right now."} Your successful results are saved temporarily; retry the scan shortly for the remaining messages.`
        : result.candidates.length
        ? "Review each account match. A unique last-four match is selected automatically. If no account matches and a suffix is available, a masked account is created on import; without a suffix, choose an existing account."
        : "No new transaction candidates were found.",
    );
  };

  useEffect(() => {
    if (!E.profileLoaded) return;
    let cancelled = false;
    void getSmsPendingReview().then((pending) => {
      if (!cancelled && pending?.result && typeof pending.result === "object" && "candidates" in pending.result) {
        applyPreviewResult(pending.result as rest.SmsPreview);
      }
    });
    return () => { cancelled = true; };
  }, [E.profileLoaded]);

  const syncSms = async () => {
    setSmsBusy(true);
    setSmsMessage("");
    try {
      await clearSmsPendingReview();
      const result = await previewRecentSms((processed, total, backgroundNotificationsAvailable) => {
        setSmsMessage(processed > 0
          ? `Parsing messages ${processed} of ${total}… This can take a few minutes.`
          : backgroundNotificationsAvailable
          ? "The scan is queued. You can leave the app; Android will check in the background and notify you when it finishes."
          : "The scan is queued. Keep the app open to review when parsing finishes; background notification permission is unavailable.");
      });
      applyPreviewResult(result);
    } catch (error: any) {
      setSmsMessage(error?.message || "Could not import SMS messages.");
    } finally {
      setSmsBusy(false);
    }
  };

  const parsePastedSms = async (rawText: string) => {
    const chunks = rawText
      .split(/\n{2,}/)
      .map((item) => item.trim())
      .filter(Boolean)
      .slice(0, 25);
    if (!chunks.length) {
      setSmsMessage("Paste at least one payment SMS message to parse.");
      return;
    }
    setSmsBusy(true);
    setSmsMessage("");
    try {
      const now = Date.now();
      const tzOffset = -new Date(now).getTimezoneOffset();
      const messages: SmsInboxMessage[] = chunks.map((body, idx) => ({
        id: `pasted-${now}-${idx}`,
        sender: "MANUAL-SMS",
        body: body.slice(0, 5000),
        timestamp: now - idx * 60000,
        timezone_offset_minutes: tzOffset,
      }));
      const result = await rest.apiPreviewSms(messages, (processed, total) => {
        setSmsMessage(processed > 0 ? `Parsing messages ${processed} of ${total}…` : "Starting SMS parser…");
      });
      applyPreviewResult(result);
    } catch (error: any) {
      setSmsMessage(error?.message || "Could not parse the pasted SMS message.");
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
      if (!Number.isFinite(candidate.amount) || candidate.amount <= 0 || !/^[A-Z]{3}$/.test(candidate.currency) || !/^\d{4}-\d{2}-\d{2}$/.test(candidate.date) || !candidate.description.trim()) return false;
      if (candidate.account_id === SMS_CREATE_ACCOUNT) return lastFour(candidate.account_mask).length === 4 && candidate.amount > 0 && !!candidate.description.trim();
      const account = E.accounts.find((item) => item.id === candidate.account_id);
      return account && account.currency === candidate.currency && account.type === (candidate.instrument_type || "bank") && (!candidate.account_mask || !account.accountMask || account.accountMask === lastFour(candidate.account_mask));
    });
    if (!valid) {
      setSmsMessage("Correct each amount, currency, date, and account selection before importing.");
      return;
    }
    const accountsToCreate = [...new Set(selected.filter((candidate) => candidate.account_id === SMS_CREATE_ACCOUNT).map((candidate) => {
      const type = candidate.instrument_type === "credit" ? "Credit card" : candidate.instrument_type === "cash" ? "Cash account" : "Bank account";
      return `${type} · ${candidate.institution_name || "account"} · ••${lastFour(candidate.account_mask)} · ${candidate.currency}`;
    }))];
    if (accountsToCreate.length && !accountCreationApproved) {
      const confirmMsg = `If no matching account exists at save time, FinSight will create:\n${accountsToCreate.join("\n")}\n\nThen it will import the selected transactions. Only last-four digits are stored.`;
      if (Platform.OS === "web" && typeof window !== "undefined") {
        if (!window.confirm(`${accountsToCreate.length === 1 ? "Create this account?" : "Create these accounts?"}\n\n${confirmMsg}`)) return;
      } else {
        Alert.alert(
          accountsToCreate.length === 1 ? "Create this account?" : "Create these accounts?",
          confirmMsg,
          [
            { text: "Cancel", style: "cancel" },
            { text: "Create & import", onPress: () => { void commitSms(true); } },
          ],
        );
        return;
      }
    }
    setSmsBusy(true);
    try {
      const result = await rest.apiCommitSms(
        selected.map(({ selected: _selected, commit_error: _commitError, ...candidate }) => ({
          ...candidate,
          account_id: candidate.account_id === SMS_CREATE_ACCOUNT ? null : candidate.account_id || null,
        })),
      );
      await clearSmsPendingReview();
      await E.refreshCloud();
      const failed = new Map((result.errors || []).map((item) => [item.fingerprint, item.error]));
      setSmsCandidates((items) =>
        items
          .filter((item) => !item.selected || failed.has(item.fingerprint))
          .map((item) => ({ ...item, commit_error: failed.get(item.fingerprint) })),
      );
      const created = result.created_accounts?.length ? ` · created ${result.created_accounts.map((account) => account.name).join(", ")}` : "";
      const pendingCount = smsCandidates.filter((item) => !item.selected || failed.has(item.fingerprint)).length;
      setSmsMessage(
        `${result.imported} imported · ${result.duplicates} already imported${created}.${failed.size ? ` ${failed.size} need account/detail review.` : ""}${pendingCount > failed.size ? ` ${pendingCount - failed.size} left unselected.` : ""}${result.historyWarning ? ` ${result.historyWarning}` : ""}`,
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
    syncSms,
    parsePastedSms,
    commitSms,
  };
}

export function SmsReviewList({
  E,
  ctx,
  smsBusy,
  smsMessage,
  smsCandidates,
  setSmsCandidates,
  smsScanSummary,
  commitSms,
}: {
  E: Engine;
  ctx: Ctx;
  smsBusy: boolean;
  smsMessage: string;
  smsCandidates: ReviewableSmsCandidate[];
  setSmsCandidates: React.Dispatch<React.SetStateAction<ReviewableSmsCandidate[]>>;
  smsScanSummary: string;
  commitSms: (approved?: boolean) => Promise<void>;
}) {
  return (
    <>
      {smsBusy && (
        <View style={{ flexDirection: "row", alignItems: "center", gap: 10, marginTop: 10 }}>
          <WebSpinner label="Scanning payment messages" color={ctx.T.mint} />
          <Text style={ctx.s.meta}>{smsMessage || "Filtering and parsing payment alerts…"}</Text>
        </View>
      )}
      {!!smsScanSummary && <Text style={[ctx.s.meta, { marginTop: 10 }]}>{smsScanSummary}</Text>}
      {smsCandidates.map((candidate, index) => (
        <View key={candidate.fingerprint} style={[ctx.s.cat, { borderTopWidth: 1, borderTopColor: ctx.T.edge, marginTop: 8, paddingTop: 10 }]}>
          <Pressable onPress={() => setSmsCandidates((items) => items.map((item, i) => (i === index ? { ...item, selected: !item.selected } : item)))}>
            <Text style={ctx.s.title}>{candidate.selected ? "☑" : "□"} {candidate.type.toUpperCase()} · {candidate.currency} {candidate.amount}</Text>
          </Pressable>
          <Text style={[ctx.s.meta, { marginBottom: 5 }]}>Transaction type</Text>
          <Chips ctx={ctx} options={["expense", "income"]} value={candidate.type} onChange={(value) => setSmsCandidates((items) => items.map((item, i) => (i === index ? { ...item, type: value as SmsCandidate["type"] } : item)))} />
          <Field ctx={ctx} label="Description" value={candidate.description} onChangeText={(value) => setSmsCandidates((items) => items.map((item, i) => (i === index ? { ...item, description: value } : item)))} />
          <Field ctx={ctx} label="Amount" value={String(candidate.amount)} keyboardType="decimal-pad" onChangeText={(value) => setSmsCandidates((items) => items.map((item, i) => (i === index ? { ...item, amount: Number(value) } : item)))} />
          <Field ctx={ctx} label="Category" value={candidate.category} onChangeText={(value) => setSmsCandidates((items) => items.map((item, i) => (i === index ? { ...item, category: value } : item)))} />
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
            placeholder="5352"
          />
          <Text style={[ctx.s.meta, { marginBottom: 5 }]}>Detected account type</Text>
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
          <Text style={[ctx.s.meta, { marginBottom: 5 }]}>Save to account</Text>
          {(() => {
            const suffix = lastFour(candidate.account_mask);
            const expectedType = candidate.instrument_type || "bank";
            const choices = E.accounts.filter((account) => {
              const typeMatches = expectedType === "credit" ? account.type === "credit" : expectedType === "cash" ? account.type === "cash" : account.type === "bank";
              return typeMatches && account.currency === candidate.currency && (!suffix || !account.accountMask || account.accountMask === suffix);
            });
            const hasMatchingAccount = smsAccountMatches(candidate, E.accounts).length > 0;
            const createLabel = suffix && !hasMatchingAccount ? `Create ${candidate.instrument_type === "credit" ? "credit card" : candidate.instrument_type === "cash" ? "cash account" : "bank account"} · ${candidate.institution_name || "account"} · ••${suffix} · ${candidate.currency}` : null;
            const options = [...choices.map(smsAccountLabel), ...(createLabel ? [createLabel] : [])];
            const selectedAccount = E.accounts.find((account) => account.id === candidate.account_id);
            const selectedLabel = candidate.account_id === SMS_CREATE_ACCOUNT ? createLabel || "" : selectedAccount ? smsAccountLabel(selectedAccount) : "";
            return (
              <>
                <Chips
                  ctx={ctx}
                  options={options}
                  value={selectedLabel}
                  onChange={(label) => {
                    const account = choices.find((item) => smsAccountLabel(item) === label);
                    setSmsCandidates((items) =>
                      items.map((item, i) => (i === index ? { ...item, account_id: account?.id || (label === createLabel ? SMS_CREATE_ACCOUNT : "") } : item)),
                    );
                  }}
                />
                {candidate.account_id === SMS_CREATE_ACCOUNT && (
                  <Text style={[ctx.s.meta, { marginTop: 2 }]}>This account will be created when you import the selected transaction.</Text>
                )}
                {!suffix && !options.length && (
                  <Text style={ctx.s.meta}>No last-four code was detected. Select an existing account with the same currency.</Text>
                )}
              </>
            );
          })()}
          <Text style={ctx.s.meta}>Transaction date · {candidate.date}</Text>
          {!!candidate.commit_error && <Text accessibilityRole="alert" style={ctx.s.help}>{candidate.commit_error}</Text>}
        </View>
      ))}
      {!!smsCandidates.length && (
        <View style={{ marginTop: 10 }}>
          <PrimaryButton
            ctx={ctx}
            label={smsBusy ? "Saving…" : `Import selected (${smsCandidates.filter((item) => item.selected).length})`}
            onPress={() => { void commitSms(); }}
            disabled={smsBusy || !E.cloud}
          />
        </View>
      )}
      {!!smsMessage && <Text accessibilityRole="alert" style={[ctx.s.help, { marginTop: 8 }]}>{smsMessage}</Text>}
    </>
  );
}
