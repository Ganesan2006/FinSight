const { SMS_SERVICE_URL, SMS_SERVICE_TIMEOUT_MS } = require("../core/config");

const HEALTH_TIMEOUT_MS = 5000;

function serviceUrl(path) {
  return new URL(path.replace(/^\/+/, ""), `${SMS_SERVICE_URL}/`).toString();
}

async function checkSmsService() {
  try {
    const response = await fetch(serviceUrl("health"), {
      method: "GET",
      signal: AbortSignal.timeout(HEALTH_TIMEOUT_MS),
    });
    return response.ok;
  } catch {
    return false;
  }
}

async function forwardSms(path, payload, authorization) {
  try {
    const response = await fetch(serviceUrl(path), {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: authorization,
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(SMS_SERVICE_TIMEOUT_MS),
    });
    const responseBody = await response.json().catch(() => ({}));
    if (!response.ok) {
      return { status: response.status, body: { error: responseBody.detail || responseBody.error || "SMS processing failed." } };
    }
    return { status: response.status, body: responseBody };
  } catch (error) {
    const code = error?.cause?.code || error?.code || error?.name || "unknown";
    console.error("[sms-service] Request failed: " + code);
    if (error?.name === "TimeoutError" || error?.name === "AbortError") {
      return {
        status: 504,
        body: { error: "SMS processing timed out. Check SMS_SERVICE_URL and SMS_SERVICE_TIMEOUT_MS." },
      };
    }
    return {
      status: 503,
      body: { error: "SMS processing service is unavailable. Check SMS_SERVICE_URL and the SMS service deployment." },
    };
  }
}

const forwardSmsPreview = (messages, authorization) => forwardSms("/api/sms/preview", { messages }, authorization);
const forwardSmsLatestPreview = (authorization) => forwardSmsPreviewStatus("latest", authorization);
const forwardSmsCommit = (transactions, authorization) => forwardSms("/api/sms/commit", { transactions }, authorization);
const forwardSmsDismiss = (fingerprints, authorization) => forwardSms("/api/sms/dismiss", { fingerprints }, authorization);

async function forwardSmsPreviewStatus(jobId, authorization) {
  try {
    const response = await fetch(serviceUrl(`/api/sms/preview/${encodeURIComponent(jobId)}`), {
      method: "GET",
      headers: { Authorization: authorization },
      signal: AbortSignal.timeout(10000),
    });
    const responseBody = await response.json().catch(() => ({}));
    if (!response.ok) {
      return { status: response.status, body: { error: responseBody.detail || responseBody.error || "Could not get SMS preview status." } };
    }
    return { status: response.status, body: responseBody };
  } catch (error) {
    const code = error?.cause?.code || error?.code || error?.name || "unknown";
    console.error("[sms-service] Status request failed: " + code);
    return { status: 503, body: { error: "SMS processing service is unavailable. Check SMS_SERVICE_URL and the SMS service deployment." } };
  }
}

const forwardSmsPreviewRetry = (jobId, authorization) => forwardSms(`/api/sms/preview/${encodeURIComponent(jobId)}/retry`, {}, authorization);

module.exports = {
  forwardSmsPreview,
  forwardSmsLatestPreview,
  forwardSmsPreviewStatus,
  forwardSmsPreviewRetry,
  forwardSmsCommit,
  forwardSmsDismiss,
  checkSmsService,
};
