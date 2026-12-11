require("dotenv").config({ path: require("path").join(__dirname, "../.env") });

const PORT = Number(process.env.API_PORT || process.env.PORT || 4000);
if (!Number.isInteger(PORT) || PORT < 1 || PORT > 65535) {
  throw new Error("API_PORT/PORT must be a valid TCP port between 1 and 65535.");
}
// Bind to all host interfaces so the LAN address configured in the Expo app can reach it.
const API_HOST = process.env.API_HOST || "0.0.0.0";
const JWT_SECRET = process.env.JWT_SECRET || "";
if (JWT_SECRET.length < 32 || JWT_SECRET === "change-me-in-production") {
  throw new Error("Set JWT_SECRET to a private random value of at least 32 characters in backend/.env.");
}

const isProduction = process.env.NODE_ENV === "production";
const configuredSmsServiceUrl = (process.env.SMS_SERVICE_URL || "").trim();
if (!configuredSmsServiceUrl && isProduction) {
  throw new Error("Set SMS_SERVICE_URL to the deployed SMS parser base URL in production.");
}

const smsServiceUrlInput = configuredSmsServiceUrl || "http://127.0.0.1:8000";
let parsedSmsServiceUrl;
try {
  parsedSmsServiceUrl = new URL(smsServiceUrlInput);
} catch {
  throw new Error("SMS_SERVICE_URL must be an absolute HTTP or HTTPS base URL.");
}
if (!["http:", "https:"].includes(parsedSmsServiceUrl.protocol)
  || parsedSmsServiceUrl.username
  || parsedSmsServiceUrl.password
  || parsedSmsServiceUrl.search
  || parsedSmsServiceUrl.hash) {
  throw new Error("SMS_SERVICE_URL must be an HTTP(S) base URL without credentials, query, or fragment.");
}
const smsServiceHostname = parsedSmsServiceUrl.hostname.toLowerCase().replace(/^\[|\]$/g, "");
if (isProduction && ["localhost", "127.0.0.1", "::1"].includes(smsServiceHostname)) {
  throw new Error("SMS_SERVICE_URL cannot point to localhost in production; use the deployed SMS service URL.");
}
const SMS_SERVICE_URL = `${parsedSmsServiceUrl.origin}${parsedSmsServiceUrl.pathname.replace(/\/+$/, "")}`;
const SMS_SERVICE_TIMEOUT_MS = Number(process.env.SMS_SERVICE_TIMEOUT_MS || 120000);
if (!Number.isInteger(SMS_SERVICE_TIMEOUT_MS) || SMS_SERVICE_TIMEOUT_MS < 1000 || SMS_SERVICE_TIMEOUT_MS > 300000) {
  throw new Error("SMS_SERVICE_TIMEOUT_MS must be an integer between 1000 and 300000.");
}

module.exports = { PORT, API_HOST, JWT_SECRET, SMS_SERVICE_URL, SMS_SERVICE_TIMEOUT_MS };
