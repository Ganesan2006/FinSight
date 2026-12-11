const express = require("express");
const { checkSmsService } = require("../service/sms.service");

const router = express.Router();

router.get("/health", (_req, res) => res.json({ ok: true, storage: "supabase-postgres", time: new Date().toISOString() }));
router.get("/health/sms", async (_req, res) => {
  const available = await checkSmsService();
  res.status(available ? 200 : 503).json({ ok: available, service: "sms-parser" });
});

module.exports = router;
