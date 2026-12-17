const express = require("express");
const cors = require("cors");
const zlib = require("zlib");

const app = express();
app.set("trust proxy", 1);
app.use(cors());
app.use(express.json({ limit: "2mb" }));
app.use((req, res, next) => {
  const originalJson = res.json.bind(res);
  res.json = (body) => {
    const acceptsGzip = /\bgzip\b/i.test(String(req.headers["accept-encoding"] || ""));
    if (!acceptsGzip || req.method === "HEAD") return originalJson(body);
    const payload = Buffer.from(JSON.stringify(body));
    if (payload.length < 1024) {
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      return res.send(payload);
    }
    zlib.gzip(payload, (err, compressed) => {
      if (err || res.headersSent) return originalJson(body);
      res.setHeader("Content-Encoding", "gzip");
      res.setHeader("Vary", "Accept-Encoding");
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.send(compressed);
    });
    return res;
  };
  next();
});

module.exports = app;
