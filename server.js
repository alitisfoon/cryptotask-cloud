require("dotenv").config();
const express = require("express");
const cors = require("cors");
const jwt = require("jsonwebtoken");
const path = require("path");

const app = express();
const PORT = process.env.PORT || 3050;
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || "change_this_password";
const JWT_SECRET = process.env.JWT_SECRET || "change_this_secret_key";

app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, "public")));

let adminConfig = {
  walletAddress: "",
  network: "BEP20",
  userShare: 65,
  feeReserve: 5,
  adminShare: 30,
  minWithdraw: 2,
  adminProfitPool: 0
};

const failedAttempts = new Map();

function verifyAdmin(req, res, next) {
  const authHeader = req.headers.authorization || "";
  const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7) : "";
  if (!token) {
    return res.status(401).json({ ok: false, message: "توکن احراز هویت ارسال نشده است." });
  }
  try {
    req.admin = jwt.verify(token, JWT_SECRET);
    next();
  } catch (err) {
    return res.status(401).json({ ok: false, message: "نشست مدیریت نامعتبر یا منقضی شده است." });
  }
}

app.get("/api/health", (req, res) => {
  res.json({ ok: true, status: "running" });
});

app.post("/api/admin/login", (req, res) => {
  const ip = req.ip || "unknown";
  const record = failedAttempts.get(ip) || { count: 0, lockUntil: 0 };
  const now = Date.now();

  if (record.lockUntil > now) {
    const waitSec = Math.ceil((record.lockUntil - now) / 1000);
    return res.status(429).json({
      ok: false,
      message: `تلاش‌های ناموفق زیاد بود. ${waitSec} ثانیه دیگر دوباره تلاش کنید.`
    });
  }

  const { password } = req.body || {};
  if (!password || password !== ADMIN_PASSWORD) {
    record.count += 1;
    if (record.count >= 5) {
      record.lockUntil = now + 15 * 60 * 1000;
      record.count = 0;
    }
    failedAttempts.set(ip, record);
    return res.status(401).json({ ok: false, message: "رمز مدیریت اشتباه است." });
  }

  failedAttempts.delete(ip);
  const token = jwt.sign({ role: "admin" }, JWT_SECRET, { expiresIn: "12h" });
  return res.json({ ok: true, token, expiresIn: "12h" });
});

app.get("/api/admin/config", verifyAdmin, (req, res) => {
  res.json({ ok: true, config: adminConfig });
});

app.post("/api/admin/config", verifyAdmin, (req, res) => {
  const { walletAddress, network, userShare, feeReserve, adminShare, minWithdraw } = req.body || {};
  const u = Number(userShare);
  const f = Number(feeReserve);
  const a = Number(adminShare);

  if (u + f + a !== 100) {
    return res.status(400).json({ ok: false, message: "مجموع درصدها باید دقیقاً ۱۰۰ باشد." });
  }

  adminConfig = {
    ...adminConfig,
    walletAddress: typeof walletAddress === "string" ? walletAddress.trim() : adminConfig.walletAddress,
    network: network === "TRC20" ? "TRC20" : "BEP20",
    userShare: u,
    feeReserve: f,
    adminShare: a,
    minWithdraw: Number(minWithdraw) > 0 ? Number(minWithdraw) : adminConfig.minWithdraw
  };

  res.json({ ok: true, config: adminConfig });
});

app.post("/api/campaign/deposit", (req, res) => {
  const amount = Number(req.body?.amount || 0);
  if (amount <= 0) {
    return res.status(400).json({ ok: false, message: "مبلغ شارژ نامعتبر است." });
  }

  const userPool = +(amount * (adminConfig.userShare / 100)).toFixed(6);
  const feePool = +(amount * (adminConfig.feeReserve / 100)).toFixed(6);
  const adminProfit = +(amount * (adminConfig.adminShare / 100)).toFixed(6);

  adminConfig.adminProfitPool = +(adminConfig.adminProfitPool + adminProfit).toFixed(6);

  res.json({
    ok: true,
    split: { amount, userPool, feePool, adminProfit },
    adminProfitPool: adminConfig.adminProfitPool
  });
});

app.post("/api/admin/claim-profit", verifyAdmin, (req, res) => {
  if (!adminConfig.walletAddress) {
    return res.status(400).json({ ok: false, message: "ابتدا آدرس کیف پول ادمین را ثبت کنید." });
  }
  if (adminConfig.adminProfitPool <= 0) {
    return res.status(400).json({ ok: false, message: "سود قابل برداشت صفر است." });
  }

  const claimedAmount = adminConfig.adminProfitPool;
  adminConfig.adminProfitPool = 0;

  res.json({
    ok: true,
    claimedAmount,
    walletAddress: adminConfig.walletAddress,
    network: adminConfig.network
  });
});

app.listen(PORT, () => {
  console.log(`CryptoTask server running on port ${PORT}`);
});