const fs = require('fs');
const path = require('path');
const express = require('express');
const cors = require('cors');
const morgan = require('morgan');
const env = require('./config/env');
const routes = require('./routes');
const { notFound, errorHandler } = require('./middlewares/errorHandler');

const app = express();

app.disable('x-powered-by');
if (env.trustProxy) app.set('trust proxy', 1);
app.use(cors({ origin: env.clientUrls, credentials: true }));
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true }));
if (env.nodeEnv !== 'test') app.use(morgan('dev'));

// ไฟล์รูปภาพเมนูที่อัปโหลด
app.use('/uploads', express.static(env.upload.dir, { maxAge: '7d' }));
// รูปเมนูตั้งต้น (database/menu-images, อยู่ใน git) — ใช้เมื่อไม่มีไฟล์ใน uploads/menus เช่นบน Render หลัง deploy
app.use('/uploads/menus', express.static(path.join(__dirname, '../database/menu-images'), { maxAge: '7d' }));

app.use('/api', routes);

// Production: เสิร์ฟหน้าเว็บ (frontend/dist) จาก backend เดียวกัน — ทุก path ที่ไม่ใช่ API/ไฟล์ ส่ง index.html (React Router)
if (fs.existsSync(path.join(env.clientDist, 'index.html'))) {
  // ไฟล์ใน assets/ มี hash ในชื่อ -> cache ได้นาน
  app.use('/assets', express.static(path.join(env.clientDist, 'assets'), { maxAge: '1y', immutable: true }));
  app.use(express.static(env.clientDist, { index: false }));
  app.use((req, res, next) => {
    if (req.method !== 'GET' || /^\/(api|uploads|socket\.io)(\/|$)/.test(req.path)) return next();
    res.set('Cache-Control', 'no-cache');
    res.sendFile(path.join(env.clientDist, 'index.html'));
  });
}

app.use(notFound);
app.use(errorHandler);

module.exports = app;
