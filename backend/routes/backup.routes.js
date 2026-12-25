const express = require("express");
const { requireAuth } = require("../core/auth");
const { sanitizeServerError } = require("../core/errors");
const { exportBackupPayload, restoreBackupPayload } = require("../service/backup.service");
const { logSecurityEvent } = require("../service/audit.service");
const { rateLimit } = require("../service/rate-limit.service");

const router = express.Router();
const backupLimit = rateLimit({ max: 15 });

router.post("/backup/export", requireAuth, backupLimit, async (req, res) => {
  try {
    const passphrase = typeof req.body?.passphrase === "string" ? req.body.passphrase : "";
    const payload = await exportBackupPayload(req.user.sub, passphrase);
    await logSecurityEvent(req.user.sub, "backup_exported", { encrypted: Boolean(payload.encrypted) }, req);
    res.json(payload);
  } catch (e) {
    res.status(e.status || 500).json({ error: e.status ? e.message : sanitizeServerError(e, "Could not export backup.") });
  }
});

router.post("/backup/restore", requireAuth, backupLimit, async (req, res) => {
  try {
    const backup = req.body?.backup;
    const passphrase = typeof req.body?.passphrase === "string" ? req.body.passphrase : "";
    const confirm = Boolean(req.body?.confirm);
    const result = await restoreBackupPayload(req.user.sub, backup, passphrase, confirm);
    if (confirm) {
      await logSecurityEvent(req.user.sub, "backup_restored", {
        accountsAdded: result.accountsAdded,
        transactionsAdded: result.transactionsAdded,
        duplicatesSkipped: result.duplicatesSkipped,
      }, req);
    }
    res.json(result);
  } catch (e) {
    res.status(e.status || 500).json({ error: e.status ? e.message : sanitizeServerError(e, "Could not restore backup.") });
  }
});

module.exports = router;
