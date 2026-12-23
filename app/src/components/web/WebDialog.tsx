// Cross-platform accessible modal + confirmation dialog:
// Uses native HTML <dialog> top-layer API on web (with closedby="any", scroll containment,
// @starting-style & [data-closing] fallback) and React Native Modal on Android/iOS.
import React, { useEffect, useId, useRef, useState } from "react";
import { Modal, Platform, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { BlurView } from "expo-blur";
import { X } from "lucide-react-native";
import type { Ctx } from "../glass/primitives";

let cachedDisplayTransitionSupport: boolean | undefined;

function canTransitionDisplay(): boolean {
  if (cachedDisplayTransitionSupport !== undefined) return cachedDisplayTransitionSupport;
  if (typeof window === "undefined" || !window.CSS?.supports?.("transition-behavior", "allow-discrete") || !document.body) {
    return false;
  }
  const probe = document.createElement("div");
  probe.style.cssText = "transition: display 1s allow-discrete !important; display: block;";
  document.body.appendChild(probe);
  getComputedStyle(probe).display;
  probe.style.display = "none";
  cachedDisplayTransitionSupport = getComputedStyle(probe).display === "block";
  probe.remove();
  return cachedDisplayTransitionSupport;
}

function supportsTopLayerExit(): boolean {
  return typeof window !== "undefined" && Boolean(window.CSS?.supports?.("overlay", "auto")) && canTransitionDisplay();
}

async function closeTopLayerDialog(dialog: HTMLDialogElement): Promise<void> {
  if (!dialog.open) return;
  if (!supportsTopLayerExit()) {
    dialog.setAttribute("data-closing", "");
    const animations = dialog.getAnimations ? dialog.getAnimations({ subtree: true }) : [];
    if (animations.length > 0) {
      await Promise.race([
        Promise.allSettled(animations.map((a) => a.finished)),
        new Promise<void>((resolve) => setTimeout(resolve, 500)),
      ]);
    }
    if (!dialog.hasAttribute("data-closing")) return;
    dialog.removeAttribute("data-closing");
  }
  if (dialog.open) dialog.close();
}

export interface AdaptiveDialogProps {
  visible: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  ctx: Ctx;
  children: React.ReactNode;
  maxWidth?: number;
}

export function AdaptiveDialog({ visible, onClose, title, subtitle, ctx, children, maxWidth = 500 }: AdaptiveDialogProps) {
  const titleId = useId();
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const [hasContent, setHasContent] = useState(visible);

  useEffect(() => {
    if (visible) setHasContent(true);
  }, [visible]);

  useEffect(() => {
    if (Platform.OS !== "web") return;
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (visible && !dialog.open) {
      dialog.removeAttribute("data-closing");
      dialog.showModal();
    } else if (!visible && dialog.open) {
      void closeTopLayerDialog(dialog);
    }
  }, [visible]);

  useEffect(() => {
    if (Platform.OS !== "web") return;
    const dialog = dialogRef.current;
    if (!dialog) return;

    const handleCancel = (event: Event) => {
      event.preventDefault();
      void closeTopLayerDialog(dialog);
    };

    const handleClose = () => {
      dialog.returnValue = "";
      dialog.removeAttribute("data-closing");
      setHasContent(false);
      onCloseRef.current();
    };

    dialog.addEventListener("cancel", handleCancel);
    dialog.addEventListener("close", handleClose);

    // Light-dismiss fallback for browsers without <dialog closedby="any">
    let removeLightDismiss: (() => void) | undefined;
    if (!("closedBy" in HTMLDialogElement.prototype)) {
      const outside = (e: PointerEvent) => {
        const r = dialog.getBoundingClientRect();
        return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
      };
      let pressedOutside = false;
      const onPointerDown = (e: PointerEvent) => {
        pressedOutside = outside(e);
      };
      const onPointerUp = (e: PointerEvent) => {
        if (pressedOutside && outside(e)) void closeTopLayerDialog(dialog);
      };
      dialog.addEventListener("pointerdown", onPointerDown);
      dialog.addEventListener("pointerup", onPointerUp);
      removeLightDismiss = () => {
        dialog.removeEventListener("pointerdown", onPointerDown);
        dialog.removeEventListener("pointerup", onPointerUp);
      };
    }

    return () => {
      dialog.removeEventListener("cancel", handleCancel);
      dialog.removeEventListener("close", handleClose);
      removeLightDismiss?.();
    };
  }, []);

  if (Platform.OS === "web") {
    const DialogTag = "dialog" as any;
    const HeadingTag = "h1" as any;
    const ButtonTag = "button" as any;
    return (
      <DialogTag
        ref={dialogRef}
        className="fs-dialog"
        data-theme={ctx.T.name}
        closedby="any"
        aria-labelledby={titleId}
        style={{ maxWidth: maxWidth ?? 540 }}
      >
        {hasContent && (
          <View style={{ padding: ctx.layout?.isCompact ? 14 : 20, maxHeight: "86dvh" as any }}>
            <View style={[ctx.s.herotop, { marginBottom: 12, gap: 12 }]}>
              <View style={{ flex: 1, minWidth: 0 }}>
                <HeadingTag
                  id={titleId}
                  style={{
                    margin: 0,
                    fontSize: 20,
                    fontFamily: '"Alata", sans-serif',
                    fontWeight: 400,
                    color: ctx.T.onSurface,
                    lineHeight: "26px",
                  }}
                >
                  {title}
                </HeadingTag>
                {!!subtitle && <Text style={[ctx.s.meta, { marginTop: 3 }]}>{subtitle}</Text>}
              </View>
              <ButtonTag
                type="button"
                aria-label={`Close ${title}`}
                onClick={() => {
                  if (dialogRef.current) void closeTopLayerDialog(dialogRef.current);
                }}
                style={{
                  width: 34,
                  height: 34,
                  borderRadius: 9999,
                  border: `1px solid ${ctx.T.outlineVariant}`,
                  background: ctx.T.surfaceContainerLow,
                  color: ctx.T.onSurface,
                  display: "inline-flex",
                  alignItems: "center",
                  justifyContent: "center",
                  cursor: "pointer",
                  flexShrink: 0,
                }}
              >
                <X size={16} color={ctx.T.onSurface} />
              </ButtonTag>
            </View>
            <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
              {children}
            </ScrollView>
          </View>
        )}
      </DialogTag>
    );
  }

  const sheetBody = (
    <>
      <View style={ctx.s.modalHandle} />
      <View style={[ctx.s.herotop, { marginBottom: 12, gap: 12 }]}>
        <View style={{ flex: 1 }}>
          <Text style={ctx.s.modalTitle}>{title}</Text>
          {!!subtitle && <Text style={ctx.s.meta}>{subtitle}</Text>}
        </View>
        <Pressable accessibilityRole="button" accessibilityLabel={`Close ${title}`} onPress={onClose} hitSlop={10}>
          <X color={ctx.T.onSurface} size={18} />
        </Pressable>
      </View>
      <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
        {children}
      </ScrollView>
    </>
  );

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.nativeRoot}>
        <Pressable style={ctx.s.scrim} onPress={onClose} />
        {Platform.OS === "android" ? (
          <View style={ctx.s.modal}>{sheetBody}</View>
        ) : (
          <BlurView intensity={ctx.T.sheetBlurIntensity} tint={ctx.T.name as any} style={ctx.s.modal}>
            {sheetBody}
          </BlurView>
        )}
      </View>
    </Modal>
  );
}

export interface ConfirmOption {
  label: string;
  onPress: () => unknown | Promise<unknown>;
  tone?: "primary" | "danger" | "neutral";
}

export interface ConfirmDialogProps {
  visible: boolean;
  onClose: () => void;
  title: string;
  message: string;
  ctx: Ctx;
  actions: ConfirmOption[];
}

export function ConfirmDialog({ visible, onClose, title, message, ctx, actions }: ConfirmDialogProps) {
  return (
    <AdaptiveDialog visible={visible} onClose={onClose} title={title} ctx={ctx} maxWidth={420}>
      <Text style={[ctx.s.meta, { lineHeight: 20, color: ctx.T.onSurfaceVariant, marginBottom: 16 }]}>
        {message}
      </Text>
      <View style={{ gap: 8 }}>
        {actions.map((action) => {
          const isDanger = action.tone === "danger";
          const isPrimary = action.tone === "primary";
          return (
            <Pressable
              key={action.label}
              accessibilityRole="button"
              onPress={() => {
                onClose();
                void action.onPress();
              }}
              style={[
                isPrimary ? ctx.s.save : isDanger ? ctx.s.deleteButton : ctx.s.ghostBtn,
                { marginTop: 0 },
              ]}
            >
              <Text
                style={{
                  fontWeight: "600",
                  fontSize: 14,
                  color: isPrimary ? ctx.T.onPrimary : isDanger ? ctx.T.onErrorContainer : ctx.T.onSurface,
                }}
              >
                {action.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </AdaptiveDialog>
  );
}

const styles = StyleSheet.create({
  nativeRoot: { flex: 1, justifyContent: "flex-end" },
});
