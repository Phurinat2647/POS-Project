const fs = require('fs');
const path = require('path');
// ENV_FILE เลือกไฟล์ env อื่นได้ (เช่น ENV_FILE=.env.aiven npm run db:setup) — ค่าที่ตั้งใน process.env อยู่แล้วมาก่อนเสมอ
require('dotenv').config({ path: path.resolve(__dirname, '../..', process.env.ENV_FILE || '.env') });

const bool = (v) => /^(1|true|yes|on)$/i.test(String(v || '').trim());

/**
 * SSL สำหรับฐานข้อมูลบนคลาวด์ (เช่น Aiven บังคับ SSL)
 *   DB_SSL=true                              -> เข้ารหัสการเชื่อมต่อ
 *   DB_SSL_CA=<เนื้อหา PEM หรือ path ไฟล์ ca.pem> -> ตรวจใบรับรองเซิร์ฟเวอร์ด้วย (แนะนำ)
 * ไม่ใส่ CA = เข้ารหัสแต่ไม่ตรวจใบรับรอง
 */
function dbSsl() {
  if (!bool(process.env.DB_SSL)) return undefined;
  let ca = (process.env.DB_SSL_CA || '').trim();
  if (ca && !ca.includes('BEGIN CERTIFICATE')) {
    ca = fs.readFileSync(path.resolve(__dirname, '../..', ca), 'utf8');
  }
  // บางที่เก็บค่า env หลายบรรทัดเป็น "\n" ตัวอักษร
  if (ca) return { ca: ca.replace(/\\n/g, '\n'), rejectUnauthorized: true };
  return { rejectUnauthorized: false };
}

const env = {
  nodeEnv: process.env.NODE_ENV || 'development',
  port: Number(process.env.PORT) || 5000,
  clientUrls: (process.env.CLIENT_URL || 'http://localhost:5173')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),

  db: {
    host: process.env.DB_HOST || 'localhost',
    port: Number(process.env.DB_PORT) || 3306,
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_NAME || 'food_pos',
    connectionLimit: Number(process.env.DB_CONNECTION_LIMIT) || 10,
    timezone: process.env.DB_TIMEZONE || '+07:00',
    ssl: dbSsl(),
  },

  // อยู่หลัง reverse proxy (Render/Nginx) -> ใช้ IP จริงจาก X-Forwarded-For (ใช้ใน loginLimiter)
  trustProxy: bool(process.env.TRUST_PROXY),
  // หน้าเว็บที่ build แล้ว — ถ้ามีโฟลเดอร์นี้ backend จะเสิร์ฟหน้าเว็บเองด้วย (deploy เป็น service เดียว)
  clientDist: path.resolve(__dirname, '../../..', process.env.CLIENT_DIST || 'frontend/dist'),

  jwt: {
    secret: process.env.JWT_SECRET,
    expiresIn: process.env.JWT_EXPIRES_IN || '12h',
  },
  bcryptRounds: Number(process.env.BCRYPT_SALT_ROUNDS) || 10,

  upload: {
    dir: path.resolve(__dirname, '../..', process.env.UPLOAD_DIR || 'uploads'),
    maxBytes: (Number(process.env.MAX_UPLOAD_MB) || 5) * 1024 * 1024,
  },
};

if (!env.jwt.secret || env.jwt.secret.length < 16) {
  // ไม่ยอมให้รันด้วย secret ที่ว่างหรือสั้นเกินไป
  console.error('[config] JWT_SECRET ต้องกำหนดใน .env และยาวอย่างน้อย 16 ตัวอักษร');
  process.exit(1);
}
if (env.nodeEnv === 'production' && env.jwt.secret.startsWith('change_this')) {
  console.error('[config] กรุณาเปลี่ยน JWT_SECRET ก่อนรันในโหมด production');
  process.exit(1);
}

module.exports = env;
