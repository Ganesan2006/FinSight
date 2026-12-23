// Cross-platform prioritized task scheduling, yielding, and web resource preloading.
import { Image, Platform } from "react-native";

export type TaskPriority = "user-blocking" | "user-visible" | "background";

interface SchedulerLike {
  postTask?: <T>(cb: () => T | Promise<T>, options?: { priority?: TaskPriority; signal?: AbortSignal }) => Promise<T>;
  yield?: () => Promise<void>;
}

function getWebScheduler(): SchedulerLike | undefined {
  if (Platform.OS !== "web" || typeof window === "undefined") return undefined;
  return (window as unknown as { scheduler?: SchedulerLike }).scheduler;
}

/**
 * Runs non-urgent work at the requested priority using scheduler.postTask()
 * when available, degrading gracefully to setTimeout(..., 0).
 */
export function scheduleTask<T>(
  callback: () => T | Promise<T>,
  options: { priority?: TaskPriority; signal?: AbortSignal } = {},
): Promise<T | undefined> {
  const { priority = "background", signal } = options;
  if (signal?.aborted) return Promise.resolve(undefined);

  const sched = getWebScheduler();
  if (sched?.postTask) {
    return sched.postTask(callback, signal ? { signal } : { priority }).catch((err: unknown) => {
      if ((err as { name?: string })?.name === "AbortError") return undefined;
      throw err;
    });
  }

  return new Promise<T | undefined>((resolve, reject) => {
    const delay = priority === "background" ? 16 : 0;
    const timer = setTimeout(() => {
      if (signal?.aborted) {
        resolve(undefined);
        return;
      }
      Promise.resolve().then(callback).then(resolve, reject);
    }, delay);
    if (signal && typeof signal.addEventListener === "function") {
      try {
        signal.addEventListener(
          "abort",
          () => {
            clearTimeout(timer);
            resolve(undefined);
          },
          { once: true },
        );
      } catch {
        // Fallback for minimal AbortSignal polyfills on older RN runtimes
      }
    }
  });
}

/**
 * Yields to the browser main thread so user input and paint frames are not blocked
 * by long synchronous loops (INP < 50ms budget).
 */
export async function yieldToMain(): Promise<void> {
  const sched = getWebScheduler();
  if (sched?.yield) {
    await sched.yield();
    return;
  }
  await new Promise<void>((resolve) => setTimeout(resolve, 0));
}

const injectedLinks = new Set<string>();

/**
 * Injects a <link rel="preconnect"> and dns-prefetch fallback on web for the API origin
 * so TLS/DNS handshakes warm up early.
 */
export function injectWebPreconnect(apiUrl: string): void {
  if (Platform.OS !== "web" || typeof document === "undefined" || !apiUrl) return;
  try {
    const origin = new URL(apiUrl).origin;
    if (injectedLinks.has(`preconnect:${origin}`)) return;
    injectedLinks.add(`preconnect:${origin}`);

    const preconnect = document.createElement("link");
    preconnect.rel = "preconnect";
    preconnect.href = origin;
    preconnect.crossOrigin = "anonymous";
    document.head.appendChild(preconnect);

    const dns = document.createElement("link");
    dns.rel = "dns-prefetch";
    dns.href = origin;
    document.head.appendChild(dns);
  } catch {
    // Ignore malformed local/dev URLs
  }
}

/**
 * Preloads bundled visual assets in the background without blocking first paint.
 */
export function preloadAppAssets(modules: number[]): void {
  void scheduleTask(
    async () => {
      if (Platform.OS === "web" && typeof Image !== "undefined" && typeof window !== "undefined") {
        // Resolve asset URIs safely on web
        for (const mod of modules) {
          const resolved = Image.resolveAssetSource?.(mod);
          if (resolved?.uri && !injectedLinks.has(`preload:${resolved.uri}`) && typeof document !== "undefined") {
            injectedLinks.add(`preload:${resolved.uri}`);
            const link = document.createElement("link");
            link.rel = "preload";
            link.as = "image";
            link.href = resolved.uri;
            link.setAttribute("fetchpriority", "low");
            document.head.appendChild(link);
          }
          await yieldToMain();
        }
      }
    },
    { priority: "background" },
  );
}
