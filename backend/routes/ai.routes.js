const express = require("express");
const db = require("../db");
const { requireAuth } = require("../core/auth");
const { sanitizeServerError } = require("../core/errors");
const { answerFinancialQuestion, parseNaturalLanguageTransaction } = require("../service/ai.service");
const { logSecurityEvent } = require("../service/audit.service");
const { rateLimit } = require("../service/rate-limit.service");

const router = express.Router();
const aiLimit = rateLimit({ max: 40 });

router.post("/ai/assistant", requireAuth, aiLimit, async (req, res) => {
  try {
    const question = String(req.body?.question || "").trim().slice(0, 500);
    if (!question) return res.status(400).json({ error: "Enter a question for the AI Financial Assistant." });
    const response = await answerFinancialQuestion(req.user.sub, question);
    await logSecurityEvent(req.user.sub, "ai_assistant_query", { intent: response.intent }, req);
    res.json(response);
  } catch (e) {
    res.status(e.status || 500).json({
      ...(e.code ? { code: e.code } : {}),
      error: e.status ? e.message : sanitizeServerError(e, "Could not answer this question right now."),
    });
  }
});

router.post("/ai/parse-transaction", requireAuth, aiLimit, async (req, res) => {
  try {
    const text = String(req.body?.text || "").trim().slice(0, 400);
    if (!text) return res.status(400).json({ error: "Enter a natural-language transaction description." });
    const profile = await db.findProfile(req.user.sub);
    if (!profile?.ai_assistant_enabled) {
      return res.status(403).json({
        code: "AI_CONSENT_REQUIRED",
        error: "Enable the AI Financial Assistant in Settings to use natural-language AI parsing.",
      });
    }
    const accounts = await db.list("accounts", req.user.sub);
    const suggestion = parseNaturalLanguageTransaction(text, accounts);
    res.json({ suggestion, requiresConfirmation: true });
  } catch (e) {
    res.status(500).json({ error: sanitizeServerError(e, "Could not parse transaction text.") });
  }
});

module.exports = router;
