// Startup SMS parsing trigger option: appears 1.5s after opening the signed-in app.
// Never auto-reads SMS in the background; always requires explicit user trigger & review.
import React, { useEffect, useRef, useState } from "react";
import { Platform, Pressable, Text, View } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { FileSpreadsheet, MessageSquareText, ShieldCheck, Sparkles } from "lucide-react-native";
import type { Engine } from "../../lib/engine";
import type { Ctx } from "../glass/primitives";
import { DateField, Field, PrimaryButton } from "../glass/primitives";
import { AdaptiveDialog } from "../web/WebDialog";
import { IosShortcutBridgeCard, SmsReviewList, useSmsImportFlow } from "./SmsImportPanel";
import * as rest from "../../lib/restClient";
import { hasUnscannedAndroidSms } from "../../lib/smsImport";
import {
  getIosShortcutJobIds,
  getSmsBackgroundJobs,
  getSmsLastTimestamp,
  getSmsPendingReview,
  saveSmsLastTimestamp,
} from "../../lib/smsBackgroundState";
import { RADII } from "../../theme/glass";

const SNOOZE_KEY = "finsight.sms.prompt.snoozeDate";
const STARTUP_DELAY_MS = 1500;

export function StartupSmsPrompt({ E, ctx }: { E: Engine; ctx: Ctx }) {
  const [visible, setVisible] = useState(false);
  const [pasteMode, setPasteMode] = useState(false);
  const [pastedSms, setPastedSms] = useState("");
  const [pastedSender, setPastedSender] = useState("MANUAL-SMS");
  const [pastedDate, setPastedDate] = useState(ctx.iso());
  const shownForSession = useRef(false);
  const flow = useSmsImportFlow(E);

  const isSignedIn = E.profileLoaded && Boolean(E.profile?.fullName);

  useEffect(() => {
    if (!isSignedIn) {
      shownForSession.current = false;
      setVisible(false);
      return;
    }
    if (shownForSession.current) return;

    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    (async () => {
      let hasPendingWork = false;
      try {
        const [pending, jobs, shortcutJobs, localTs] = await Promise.all([
          getSmsPendingReview(),
          getSmsBackgroundJobs(),
          getIosShortcutJobIds(),
          getSmsLastTimestamp(),
        ]);
        hasPendingWork = Boolean((pending?.result as any)?.candidates?.length || jobs.length || shortcutJobs.length);
        let watermark = localTs;
        if (!hasPendingWork && E.cloud) {
          const latest = await rest.apiGetLatestSmsPreview().catch(() => null);
          if (latest?.last_processed_timestamp) {
            watermark = Math.max(watermark, latest.last_processed_timestamp);
            await saveSmsLastTimestamp(watermark);
          }
          hasPendingWork = Boolean(
            latest && (latest.status === "queued" || latest.status === "running" || (latest.status === "completed" && latest.result?.candidates?.length)),
          );
        }
        if (!hasPendingWork) {
          // Only auto-prompt on Android when the user already has an account and unscanned SMS exist.
          // Web/iOS/first-time users can trigger SMS paste/import anytime from Settings without startup modal fatigue.
          if (Platform.OS !== "android" || E.accounts.length === 0) return;
          if (watermark > 0) {
            const hasNew = await hasUnscannedAndroidSms(watermark);
            if (!hasNew || cancelled) return;
          }
          const snoozedDate = await AsyncStorage.getItem(SNOOZE_KEY);
          const todayKey = new Date().toISOString().slice(0, 10);
          if (snoozedDate === todayKey || cancelled) return;
        }
      } catch {
        // Proceed with prompt if storage check fails
      }

      timer = setTimeout(() => {
        if (cancelled) return;
        shownForSession.current = true;
        setVisible(true);
      }, hasPendingWork ? 250 : STARTUP_DELAY_MS);
    })();

    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [isSignedIn]);

  const dismiss = () => setVisible(false);

  const snoozeToday = async () => {
    try {
      await AsyncStorage.setItem(SNOOZE_KEY, new Date().toISOString().slice(0, 10));
    } catch {
      // ignore storage errors
    }
    setVisible(false);
  };

  const isAndroid = Platform.OS === "android";

  return (
    <AdaptiveDialog
      visible={visible}
      onClose={dismiss}
      title="Scan payment SMS?"
      subtitle="Catch recent bank & card transactions while they're fresh"
      ctx={ctx}
    >
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          gap: 10,
          padding: 12,
          borderRadius: RADII.default,
          borderWidth: 1,
          borderColor: ctx.T.edgeStrong,
          backgroundColor: ctx.T.surfaceContainerLow,
          marginBottom: 12,
        }}
      >
        <View style={ctx.s.rowIcon}>
          <MessageSquareText size={16} color={ctx.T.onPrimaryContainer} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={ctx.s.title}>Explicit, review-first SMS parsing</Text>
          <Text style={[ctx.s.meta, { marginTop: 3, lineHeight: 17 }]}>
            {isAndroid
              ? "Nothing is read until you tap below. Regex filters up to 100 recent SMS for completed transactions, and you review every match before saving."
              : "Automatic SMS inbox access is Android-only. On this device, paste up to 100 payment SMS alerts to preview parsing or import a CSV."}
          </Text>
        </View>
      </View>

      {isAndroid ? (
        <PrimaryButton
          ctx={ctx}
          label={flow.smsBusy ? "Scanning SMS…" : "Scan & parse recent SMS"}
          loading={flow.smsBusy}
          disabled={flow.smsBusy || !E.cloud}
          onPress={() => { void flow.syncSms(); }}
        />
      ) : (
        <>
          {!pasteMode ? (
            <PrimaryButton
              ctx={ctx}
              label="Paste SMS to parse"
              disabled={!E.cloud}
              onPress={() => setPasteMode(true)}
            />
          ) : (
            <View style={{ marginTop: 4 }}>
              <Field
                ctx={ctx}
                label="Paste payment SMS alerts (blank line between multiple)"
                value={pastedSms}
                onChangeText={setPastedSms}
                multiline
                placeholder="e.g. Spent INR 450.00 on HDFC Bank Card XX5352 at Starbucks on 29-11-26."
              />
              <View style={{ flexDirection: "row", gap: 8 }}>
                <View style={{ flex: 1 }}>
                  <Field ctx={ctx} label="Sender (optional)" value={pastedSender} onChangeText={setPastedSender} placeholder="HDFCBK" />
                </View>
                <View style={{ flex: 1 }}>
                  <DateField ctx={ctx} label="Message date" value={pastedDate} onChangeText={setPastedDate} />
                </View>
              </View>
              <PrimaryButton
                ctx={ctx}
                label={flow.smsBusy ? "Parsing SMS…" : "Preview parsed transactions"}
                loading={flow.smsBusy}
                disabled={flow.smsBusy || !E.cloud || !pastedSms.trim()}
                onPress={() => { void flow.parsePastedSms(pastedSms, pastedSender, pastedDate); }}
              />
            </View>
          )}
          <Pressable
            accessibilityRole="button"
            style={[ctx.s.ghostBtn, { marginTop: 10 }]}
            onPress={() => {
              dismiss();
              E.setSubpage("Export data");
            }}
          >
            <FileSpreadsheet size={15} color={ctx.T.link} />
            <Text style={{ color: ctx.T.onSurface, fontSize: 12, fontWeight: "600" }}>Open CSV import instead</Text>
          </Pressable>
        </>
      )}

      {!E.cloud && (
        <Text style={[ctx.s.help, { marginTop: 8 }]}>
          Connect EXPO_PUBLIC_API_URL to enable backend SMS parsing.
        </Text>
      )}

      <SmsReviewList
        E={E}
        ctx={ctx}
        smsBusy={flow.smsBusy}
        smsMessage={flow.smsMessage}
        smsCandidates={flow.smsCandidates}
        setSmsCandidates={flow.setSmsCandidates}
        smsScanSummary={flow.smsScanSummary}
        hasRetryableSms={flow.hasRetryableSms}
        retryFailedJob={flow.retryFailedJob}
        hasMoreOlderSms={flow.hasMoreOlderSms}
        scanOlderSms={flow.scanOlderSms}
        dismissCandidates={flow.dismissCandidates}
        commitSms={flow.commitSms}
      />
      <IosShortcutBridgeCard ctx={ctx} />

      <View style={[ctx.s.securityNote, { paddingBottom: 6 }]}>
        <ShieldCheck size={14} color={ctx.T.link} />
        <Text style={[ctx.s.meta, { flex: 1 }]}>Raw SMS bodies are never stored in your ledger.</Text>
      </View>

      <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginTop: 4 }}>
        <Pressable accessibilityRole="button" onPress={() => { void snoozeToday(); }} style={{ paddingVertical: 8, paddingHorizontal: 4 }}>
          <Text style={ctx.s.meta}>Don&apos;t ask again today</Text>
        </Pressable>
        <Pressable accessibilityRole="button" onPress={dismiss} style={{ flexDirection: "row", alignItems: "center", gap: 5, paddingVertical: 8, paddingHorizontal: 6 }}>
          <Sparkles size={13} color={ctx.T.link} />
          <Text style={ctx.s.link}>Not now</Text>
        </Pressable>
      </View>
    </AdaptiveDialog>
  );
}
