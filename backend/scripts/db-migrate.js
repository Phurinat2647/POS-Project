/**
 * ปรับโครงสร้างฐานข้อมูลที่มีข้อมูลอยู่แล้วให้ตรงกับ schema.sql ล่าสุด (ไม่ลบข้อมูล)
 *   npm run db:migrate
 *
 * แต่ละขั้นตรวจสอบก่อนทำ จึงรันซ้ำได้อย่างปลอดภัย
 * แนะนำให้ backup ก่อน: mysqldump -u root food_pos > backup.sql
 */
const { pool, withTransaction } = require('../src/config/database');
const { sync } = require('../src/services/menuAvailability.service');
const env = require('../src/config/env');
const { applyEnglishNames } = require('../database/names-en');

async function checkExists(table, name) {
  const [rows] = await pool.query(
    `SELECT 1 FROM information_schema.TABLE_CONSTRAINTS
      WHERE CONSTRAINT_SCHEMA = ? AND TABLE_NAME = ? AND CONSTRAINT_NAME = ? AND CONSTRAINT_TYPE = 'CHECK'`,
    [env.db.database, table, name]
  );
  return rows.length > 0;
}

/** แทนที่ CHECK constraint เดิมด้วยตัวใหม่ (ชื่อใหม่ — ใช้ตรวจว่า migrate แล้วหรือยัง) */
async function replaceCheck(table, oldName, newName, expression) {
  if (await checkExists(table, oldName)) {
    // DROP CONSTRAINT ใช้ได้ทั้ง MariaDB 10.2+ และ MySQL 8.0.19+
    await pool.query(`ALTER TABLE \`${table}\` DROP CONSTRAINT \`${oldName}\``);
    console.log(`  - ลบ ${table}.${oldName}`);
  }
  if (!(await checkExists(table, newName))) {
    await pool.query(`ALTER TABLE \`${table}\` ADD CONSTRAINT \`${newName}\` CHECK (${expression})`);
    console.log(`  + เพิ่ม ${table}.${newName}`);
  }
}

async function columnExists(table, column) {
  const [rows] = await pool.query(
    'SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? AND COLUMN_NAME = ?',
    [env.db.database, table, column]
  );
  return rows.length > 0;
}

async function indexExists(table, name) {
  const [rows] = await pool.query(
    'SELECT 1 FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? AND INDEX_NAME = ? LIMIT 1',
    [env.db.database, table, name]
  );
  return rows.length > 0;
}

async function foreignKeyExists(table, name) {
  const [rows] = await pool.query(
    `SELECT 1 FROM information_schema.TABLE_CONSTRAINTS
      WHERE CONSTRAINT_SCHEMA = ? AND TABLE_NAME = ? AND CONSTRAINT_NAME = ? AND CONSTRAINT_TYPE = 'FOREIGN KEY'`,
    [env.db.database, table, name]
  );
  return rows.length > 0;
}

const MIGRATIONS = [
  {
    name: 'Phase 6: inventory_transactions.quantity >= 0',
    async run() {
      await replaceCheck('inventory_transactions', 'chk_inv_tx_qty', 'chk_inv_tx_quantity', '`quantity` >= 0');
    },
  },
  {
    name: 'ยอดวัตถุดิบห้ามติดลบ: ปรับยอดติดลบเป็น 0 แล้วเพิ่ม CHECK',
    async run() {
      if (await checkExists('ingredients', 'chk_ingredients_stock')) return;
      if (!(await columnExists('ingredients', 'quantity'))) return; // Phase 9.3 ย้ายยอดไป ingredient_stocks แล้ว
      await withTransaction(async (conn) => {
        const [neg] = await conn.query('SELECT id, name, quantity FROM ingredients WHERE quantity < 0 FOR UPDATE');
        for (const r of neg) {
          await conn.query('UPDATE ingredients SET quantity = 0 WHERE id = ?', [r.id]);
          await conn.query(
            `INSERT INTO inventory_transactions (ingredient_id, type, quantity, balance_after, note)
             VALUES (?, 'adjust', ?, 0, 'ปรับยอดติดลบเป็น 0 (ระบบไม่ให้ยอดติดลบแล้ว)')`,
            [r.id, -r.quantity]
          );
          console.log(`  - ${r.name}: ${r.quantity} -> 0`);
        }
      });
      // ตัว CHECK เดิม (chk_ingredients_qty ก่อน Phase 6 / chk_ingredients_min_qty ใน Phase 6) แทนด้วยตัวใหม่
      await replaceCheck('ingredients', 'chk_ingredients_qty', 'chk_ingredients_stock', '`quantity` >= 0 AND `min_quantity` >= 0');
      if (await checkExists('ingredients', 'chk_ingredients_min_qty')) {
        await pool.query('ALTER TABLE `ingredients` DROP CONSTRAINT `chk_ingredients_min_qty`');
        console.log('  - ลบ ingredients.chk_ingredients_min_qty');
      }
    },
  },
  {
    name: 'เมนูหมดอัตโนมัติเมื่อวัตถุดิบไม่พอ (menus.auto_sold_out)',
    async run() {
      if (!(await columnExists('menus', 'status'))) return; // Phase 9.3 ย้ายสถานะหมดไป menu_branch_sold_out แล้ว
      if (!(await columnExists('menus', 'auto_sold_out'))) {
        await pool.query('ALTER TABLE `menus` ADD COLUMN `auto_sold_out` TINYINT(1) NOT NULL DEFAULT 0 AFTER `status`');
        console.log('  + เพิ่ม menus.auto_sold_out');
      }
      // ปรับสถานะตามวัตถุดิบทำในขั้น Phase 9.3 (sync แยกสาขา)
    },
  },
  {
    name: 'ตัวเลือกตัดสต็อก: menu_options.recipe_extra_percent + ตาราง option_ingredients',
    async run() {
      if (!(await columnExists('menu_options', 'recipe_extra_percent'))) {
        await pool.query(
          "ALTER TABLE `menu_options` ADD COLUMN `recipe_extra_percent` DECIMAL(5,2) NOT NULL DEFAULT 0.00 COMMENT 'ตัดสต็อกตามสูตรเมนูเพิ่มกี่ % เมื่อเลือกตัวเลือกนี้ (เช่น พิเศษ = 50)' AFTER `is_default`"
        );
        console.log('  + เพิ่ม menu_options.recipe_extra_percent');
      }
      if (!(await checkExists('menu_options', 'chk_menu_options_recipe_pct'))) {
        await pool.query(
          'ALTER TABLE `menu_options` ADD CONSTRAINT `chk_menu_options_recipe_pct` CHECK (`recipe_extra_percent` >= 0 AND `recipe_extra_percent` <= 500)'
        );
        console.log('  + เพิ่ม menu_options.chk_menu_options_recipe_pct');
      }
      const [t] = await pool.query(
        'SELECT 1 FROM information_schema.TABLES WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ?',
        [env.db.database, 'option_ingredients']
      );
      if (!t.length) {
        await pool.query(`CREATE TABLE \`option_ingredients\` (
          \`option_id\`     INT UNSIGNED NOT NULL,
          \`ingredient_id\` INT UNSIGNED NOT NULL,
          \`quantity\`      DECIMAL(12,3) NOT NULL COMMENT 'ปริมาณที่ใช้ต่อ 1 จาน',
          PRIMARY KEY (\`option_id\`, \`ingredient_id\`),
          KEY \`idx_oi_ingredient\` (\`ingredient_id\`),
          CONSTRAINT \`fk_oi_option\` FOREIGN KEY (\`option_id\`) REFERENCES \`menu_options\` (\`id\`)
            ON UPDATE CASCADE ON DELETE CASCADE,
          CONSTRAINT \`fk_oi_ingredient\` FOREIGN KEY (\`ingredient_id\`) REFERENCES \`ingredients\` (\`id\`)
            ON UPDATE CASCADE ON DELETE CASCADE,
          CONSTRAINT \`chk_oi_qty\` CHECK (\`quantity\` > 0)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);
        console.log('  + สร้างตาราง option_ingredients (ใส่สูตรตัวเลือกมาตรฐานด้วย npm run db:recipes)');
      }
    },
  },
  {
    name: 'ชื่อภาษาอังกฤษของเมนู/ตัวเลือก (+ snapshot ในออเดอร์)',
    async run() {
      const columns = [
        ['menus', 'name_en', "VARCHAR(150) NULL COMMENT 'ชื่อภาษาอังกฤษ (แสดงเมื่อเลือกภาษา EN, ว่าง = ใช้ชื่อไทย)'", 'name'],
        ['menu_options', 'name_en', "VARCHAR(100) NULL COMMENT 'ชื่อภาษาอังกฤษ (ว่าง = ใช้ชื่อไทย)'", 'name'],
        ['order_items', 'menu_name_en', "VARCHAR(150) NULL COMMENT 'snapshot ชื่อภาษาอังกฤษ ณ เวลาสั่ง'", 'menu_name'],
        ['order_item_options', 'option_name_en', "VARCHAR(100) NULL COMMENT 'snapshot ชื่อภาษาอังกฤษ ณ เวลาสั่ง'", 'option_name'],
      ];
      for (const [table, column, def, after] of columns) {
        if (await columnExists(table, column)) continue;
        await pool.query(`ALTER TABLE \`${table}\` ADD COLUMN \`${column}\` ${def} AFTER \`${after}\``);
        console.log(`  + เพิ่ม ${table}.${column}`);
      }
      const { menus, options } = await applyEnglishNames(pool);
      console.log(`  ใส่ชื่ออังกฤษตั้งต้น: เมนู ${menus}, ตัวเลือก ${options}`);
      // ออเดอร์เก่า: เติม snapshot ชื่ออังกฤษจากเมนู/ตัวเลือกปัจจุบัน (เฉพาะที่ยังว่าง และชื่อไทยยังตรงกัน)
      const [a] = await pool.query(
        `UPDATE order_items oi JOIN menus m ON m.id = oi.menu_id
            SET oi.menu_name_en = m.name_en
          WHERE oi.menu_name_en IS NULL AND m.name_en IS NOT NULL AND m.name = oi.menu_name`
      );
      const [b] = await pool.query(
        `UPDATE order_item_options oo JOIN menu_options o ON o.id = oo.menu_option_id
            SET oo.option_name_en = o.name_en
          WHERE oo.option_name_en IS NULL AND o.name_en IS NOT NULL AND o.name = oo.option_name`
      );
      console.log(`  เติมชื่ออังกฤษในออเดอร์เก่า: รายการอาหาร ${a.affectedRows}, ตัวเลือก ${b.affectedRows}`);
    },
  },
  {
    name: 'ต้นทุนอื่นต่อจาน (menus.extra_cost)',
    async run() {
      if (!(await columnExists('menus', 'extra_cost'))) {
        await pool.query(
          "ALTER TABLE `menus` ADD COLUMN `extra_cost` DECIMAL(10,2) NOT NULL DEFAULT 0 COMMENT 'ต้นทุนอื่นต่อจาน (กล่อง แก๊ส แก้ว) บวกกับต้นทุนวัตถุดิบ' AFTER `price`"
        );
        await pool.query('ALTER TABLE `menus` ADD CONSTRAINT `chk_menus_extra_cost` CHECK (`extra_cost` >= 0)');
        console.log('  + เพิ่ม menus.extra_cost');
      }
    },
  },
  {
    name: 'VAT บวกเพิ่มตอนชำระ (orders.vat_rate, orders.vat_amount + settings vat_enabled/vat_rate)',
    async run() {
      if (!(await columnExists('orders', 'vat_rate'))) {
        await pool.query(
          "ALTER TABLE `orders` ADD COLUMN `vat_rate` DECIMAL(5,2) NOT NULL DEFAULT 0.00 COMMENT 'อัตรา VAT (%) ที่ใช้ตอนชำระ, 0 = ไม่คิด VAT' AFTER `discount`"
        );
        console.log('  + เพิ่ม orders.vat_rate');
      }
      if (!(await columnExists('orders', 'vat_amount'))) {
        await pool.query(
          "ALTER TABLE `orders` ADD COLUMN `vat_amount` DECIMAL(12,2) NOT NULL DEFAULT 0.00 COMMENT 'VAT ที่บวกเพิ่มจาก (subtotal - discount)' AFTER `vat_rate`"
        );
        console.log('  + เพิ่ม orders.vat_amount');
      }
      if (!(await checkExists('orders', 'chk_orders_vat'))) {
        await pool.query(
          'ALTER TABLE `orders` ADD CONSTRAINT `chk_orders_vat` CHECK (`vat_rate` >= 0 AND `vat_rate` <= 30 AND `vat_amount` >= 0)'
        );
        console.log('  + เพิ่ม orders.chk_orders_vat');
      }
      // ค่าเริ่มต้น: ปิด VAT, อัตรา 7% (ไม่ทับค่าที่ตั้งไว้แล้ว)
      const [r] = await pool.query(
        "INSERT IGNORE INTO settings (setting_key, setting_value) VALUES ('vat_enabled', '0'), ('vat_rate', '7')"
      );
      if (r.affectedRows) console.log(`  + เพิ่มค่าตั้งต้น VAT ใน settings ${r.affectedRows} คีย์`);
    },
  },
  {
    name: 'สถานะส่งมอบ (orders.status = delivered, delivered_at, delivered_by)',
    async run() {
      const [[col]] = await pool.query(
        'SELECT COLUMN_TYPE AS type FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? AND COLUMN_NAME = ?',
        [env.db.database, 'orders', 'status']
      );
      if (!col.type.includes("'delivered'")) {
        await pool.query(
          "ALTER TABLE `orders` MODIFY COLUMN `status` ENUM('pending','preparing','completed','delivered','cancelled') NOT NULL DEFAULT 'pending' COMMENT 'delivered = ส่งมอบให้ลูกค้าแล้ว (หลังครัวทำเสร็จ)'"
        );
        console.log('  + เพิ่มสถานะ delivered ใน orders.status');
      }
      if (!(await columnExists('orders', 'delivered_at'))) {
        await pool.query('ALTER TABLE `orders` ADD COLUMN `delivered_at` DATETIME NULL AFTER `completed_at`');
        console.log('  + เพิ่ม orders.delivered_at');
      }
      if (!(await columnExists('orders', 'delivered_by'))) {
        await pool.query(
          "ALTER TABLE `orders` ADD COLUMN `delivered_by` INT UNSIGNED NULL COMMENT 'ผู้ส่งมอบ' AFTER `delivered_at`, ADD KEY `idx_orders_delivered_by` (`delivered_by`), ADD CONSTRAINT `fk_orders_delivered_by` FOREIGN KEY (`delivered_by`) REFERENCES `users` (`id`) ON UPDATE CASCADE ON DELETE SET NULL"
        );
        console.log('  + เพิ่ม orders.delivered_by');
      }
    },
  },
  {
    name: 'รองรับ MySQL 8: ลบ CHECK chk_menu_options_scope (คอลัมน์ FK แบบ CASCADE) — ตรวจที่ API แทน',
    async run() {
      if (await checkExists('menu_options', 'chk_menu_options_scope')) {
        await pool.query('ALTER TABLE `menu_options` DROP CONSTRAINT `chk_menu_options_scope`');
        console.log('  - ลบ CHECK chk_menu_options_scope');
      }
    },
  },
  {
    name: 'เลือกหน่วยในสูตรอาหาร (menu_ingredients/option_ingredients.display_unit)',
    async run() {
      for (const table of ['menu_ingredients', 'option_ingredients']) {
        if (!(await columnExists(table, 'display_unit'))) {
          await pool.query(
            `ALTER TABLE \`${table}\` ADD COLUMN \`display_unit\` VARCHAR(20) NULL
               COMMENT 'หน่วยที่เลือกแสดงในสูตร เช่น กรัม (quantity ยังเป็นหน่วยหลักของวัตถุดิบ) — NULL = หน่วยหลัก' AFTER \`quantity\``
          );
          console.log(`  + ${table}.display_unit`);
        }
      }
    },
  },
  {
    name: 'Phase 9.1 หลายสาขา: ตาราง branches + users.branch_id (ข้อมูลเดิมเป็นของ "สาขาหลัก")',
    async run() {
      await pool.query(
        `CREATE TABLE IF NOT EXISTS \`branches\` (
           \`id\`         INT UNSIGNED NOT NULL AUTO_INCREMENT,
           \`name\`       VARCHAR(100) NOT NULL,
           \`address\`    VARCHAR(255) NULL,
           \`phone\`      VARCHAR(20)  NULL,
           \`is_active\`  TINYINT(1)   NOT NULL DEFAULT 1,
           \`created_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
           \`updated_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
           PRIMARY KEY (\`id\`),
           UNIQUE KEY \`uq_branches_name\` (\`name\`)
         ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`
      );
      const [[{ n }]] = await pool.query('SELECT COUNT(*) AS n FROM branches');
      if (Number(n) === 0) {
        await pool.query("INSERT INTO branches (name) VALUES ('สาขาหลัก')");
        console.log('  + สร้างสาขา "สาขาหลัก"');
      }
      if (!(await columnExists('users', 'branch_id'))) {
        await pool.query(
          `ALTER TABLE \`users\` ADD COLUMN \`branch_id\` INT UNSIGNED NULL
             COMMENT 'สาขาที่ประจำ (cashier/kitchen) — NULL = admin เห็นทุกสาขา' AFTER \`role_id\`,
           ADD KEY \`idx_users_branch\` (\`branch_id\`),
           ADD CONSTRAINT \`fk_users_branch\` FOREIGN KEY (\`branch_id\`) REFERENCES \`branches\` (\`id\`)
             ON UPDATE CASCADE ON DELETE RESTRICT`
        );
        console.log('  + เพิ่ม users.branch_id');
      }
      // พนักงานที่ยังไม่มีสาขา (cashier/kitchen) -> สาขาแรก; admin ไม่ผูกสาขา (เห็นทุกสาขา)
      const [r] = await pool.query(
        `UPDATE users u JOIN roles ro ON ro.id = u.role_id
            SET u.branch_id = (SELECT MIN(id) FROM branches)
          WHERE u.branch_id IS NULL AND ro.name <> 'admin'`
      );
      if (r.affectedRows) console.log(`  + ผูกพนักงาน ${r.affectedRows} คนกับสาขาแรก`);
    },
  },
  {
    name: 'Phase 9.2 ออเดอร์แยกสาขา: orders.branch_id + order_sequences ต่อสาขา (ออเดอร์เดิมเป็นของสาขาแรก)',
    async run() {
      const [[{ firstId }]] = await pool.query('SELECT MIN(id) AS firstId FROM branches');
      if (!firstId) throw new Error('ยังไม่มีสาขา — รันขั้น Phase 9.1 ก่อน');

      if (!(await columnExists('orders', 'branch_id'))) {
        await pool.query(
          `ALTER TABLE \`orders\` ADD COLUMN \`branch_id\` INT UNSIGNED NULL COMMENT 'สาขาที่ขาย (Phase 9.2)' AFTER \`id\``
        );
        console.log('  + เพิ่ม orders.branch_id');
      }
      const [r] = await pool.query('UPDATE orders SET branch_id = ? WHERE branch_id IS NULL', [firstId]);
      if (r.affectedRows) console.log(`  + ผูกออเดอร์เดิม ${r.affectedRows} รายการกับสาขาแรก`);
      const [[col]] = await pool.query(
        "SELECT IS_NULLABLE AS n FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'orders' AND COLUMN_NAME = 'branch_id'",
        [env.db.database]
      );
      if (col.n === 'YES') {
        await pool.query(
          "ALTER TABLE `orders` MODIFY `branch_id` INT UNSIGNED NOT NULL COMMENT 'สาขาที่ขาย (Phase 9.2)'"
        );
      }
      if (await indexExists('orders', 'uq_orders_order_no')) {
        await pool.query('ALTER TABLE `orders` DROP INDEX `uq_orders_order_no`');
        console.log('  - ลบ UNIQUE orders.order_no (เลขออเดอร์ซ้ำได้ระหว่างสาขา)');
      }
      if (!(await indexExists('orders', 'uq_orders_branch_order_no'))) {
        await pool.query('ALTER TABLE `orders` ADD UNIQUE KEY `uq_orders_branch_order_no` (`branch_id`, `order_no`)');
        console.log('  + เพิ่ม UNIQUE orders(branch_id, order_no)');
      }
      if (!(await indexExists('orders', 'idx_orders_order_no'))) {
        await pool.query('ALTER TABLE `orders` ADD KEY `idx_orders_order_no` (`order_no`)');
      }
      if (!(await indexExists('orders', 'idx_orders_branch_status'))) {
        await pool.query('ALTER TABLE `orders` ADD KEY `idx_orders_branch_status` (`branch_id`, `status`, `created_at`)');
      }
      if (!(await foreignKeyExists('orders', 'fk_orders_branch'))) {
        await pool.query(
          `ALTER TABLE \`orders\` ADD CONSTRAINT \`fk_orders_branch\` FOREIGN KEY (\`branch_id\`)
             REFERENCES \`branches\` (\`id\`) ON UPDATE CASCADE ON DELETE RESTRICT`
        );
        console.log('  + เพิ่ม FK orders.branch_id');
      }

      // ตัวนับเลขออเดอร์: (seq_date) -> (branch_id, seq_date) — ตัวนับเดิมเป็นของสาขาแรก
      if (!(await columnExists('order_sequences', 'branch_id'))) {
        await pool.query(
          'ALTER TABLE `order_sequences` ADD COLUMN `branch_id` INT UNSIGNED NOT NULL DEFAULT 0 FIRST'
        );
        await pool.query('UPDATE order_sequences SET branch_id = ?', [firstId]);
        await pool.query(
          `ALTER TABLE \`order_sequences\` ALTER \`branch_id\` DROP DEFAULT,
             DROP PRIMARY KEY, ADD PRIMARY KEY (\`branch_id\`, \`seq_date\`)`
        );
        console.log('  + order_sequences แยกตามสาขา');
      }
      if (!(await foreignKeyExists('order_sequences', 'fk_order_sequences_branch'))) {
        await pool.query(
          `ALTER TABLE \`order_sequences\` ADD CONSTRAINT \`fk_order_sequences_branch\` FOREIGN KEY (\`branch_id\`)
             REFERENCES \`branches\` (\`id\`) ON UPDATE CASCADE ON DELETE CASCADE`
        );
      }
    },
  },
  {
    name: 'Phase 9.3 สต็อกแยกสาขา: ingredient_stocks + inventory_transactions.branch_id + เมนูหมดต่อสาขา (ของเดิมเป็นของสาขาแรก)',
    async run() {
      const [[{ firstId }]] = await pool.query('SELECT MIN(id) AS firstId FROM branches');
      if (!firstId) throw new Error('ยังไม่มีสาขา — รันขั้น Phase 9.1 ก่อน');

      await pool.query(`
        CREATE TABLE IF NOT EXISTS \`ingredient_stocks\` (
          \`branch_id\`     INT UNSIGNED NOT NULL,
          \`ingredient_id\` INT UNSIGNED NOT NULL,
          \`quantity\`      DECIMAL(12,3) NOT NULL DEFAULT 0.000,
          \`updated_at\`    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
          PRIMARY KEY (\`branch_id\`, \`ingredient_id\`),
          KEY \`idx_stock_ingredient\` (\`ingredient_id\`),
          CONSTRAINT \`fk_stock_branch\` FOREIGN KEY (\`branch_id\`) REFERENCES \`branches\` (\`id\`)
            ON UPDATE CASCADE ON DELETE CASCADE,
          CONSTRAINT \`fk_stock_ingredient\` FOREIGN KEY (\`ingredient_id\`) REFERENCES \`ingredients\` (\`id\`)
            ON UPDATE CASCADE ON DELETE CASCADE,
          CONSTRAINT \`chk_ingredient_stocks_qty\` CHECK (\`quantity\` >= 0)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);
      await pool.query(`
        CREATE TABLE IF NOT EXISTS \`menu_branch_sold_out\` (
          \`branch_id\`  INT UNSIGNED NOT NULL,
          \`menu_id\`    INT UNSIGNED NOT NULL,
          \`is_auto\`    TINYINT(1) NOT NULL DEFAULT 0,
          \`created_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
          PRIMARY KEY (\`branch_id\`, \`menu_id\`),
          KEY \`idx_mbso_menu\` (\`menu_id\`),
          CONSTRAINT \`fk_mbso_branch\` FOREIGN KEY (\`branch_id\`) REFERENCES \`branches\` (\`id\`)
            ON UPDATE CASCADE ON DELETE CASCADE,
          CONSTRAINT \`fk_mbso_menu\` FOREIGN KEY (\`menu_id\`) REFERENCES \`menus\` (\`id\`)
            ON UPDATE CASCADE ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);

      // 1) ยอดคงเหลือเดิม -> คลังของสาขาแรก แล้วลบ ingredients.quantity
      if (await columnExists('ingredients', 'quantity')) {
        const [r] = await pool.query(
          `INSERT IGNORE INTO ingredient_stocks (branch_id, ingredient_id, quantity)
           SELECT ?, id, quantity FROM ingredients WHERE quantity > 0`,
          [firstId]
        );
        console.log(`  + ย้ายยอดคงเหลือ ${r.affectedRows} วัตถุดิบไปคลังของสาขาแรก`);
        await replaceCheck('ingredients', 'chk_ingredients_stock', 'chk_ingredients_min', '\`min_quantity\` >= 0');
        await pool.query('ALTER TABLE \`ingredients\` DROP COLUMN \`quantity\`');
        console.log('  - ลบ ingredients.quantity');
      }

      // 2) ประวัติสต็อกเดิมเป็นของสาขาแรก
      if (!(await columnExists('inventory_transactions', 'branch_id'))) {
        await pool.query(
          `ALTER TABLE \`inventory_transactions\` ADD COLUMN \`branch_id\` INT UNSIGNED NULL
             COMMENT 'สาขาของคลังที่เปลี่ยนยอด' AFTER \`id\``
        );
        console.log('  + เพิ่ม inventory_transactions.branch_id');
      }
      const [tx] = await pool.query('UPDATE inventory_transactions SET branch_id = ? WHERE branch_id IS NULL', [firstId]);
      if (tx.affectedRows) console.log(`  + ผูกประวัติสต็อกเดิม ${tx.affectedRows} รายการกับสาขาแรก`);
      const [[col]] = await pool.query(
        "SELECT IS_NULLABLE AS n FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'inventory_transactions' AND COLUMN_NAME = 'branch_id'",
        [env.db.database]
      );
      if (col.n === 'YES') {
        await pool.query(
          "ALTER TABLE \`inventory_transactions\` MODIFY \`branch_id\` INT UNSIGNED NOT NULL COMMENT 'สาขาของคลังที่เปลี่ยนยอด'"
        );
      }
      if (!(await indexExists('inventory_transactions', 'idx_inv_tx_branch'))) {
        await pool.query(
          'ALTER TABLE \`inventory_transactions\` ADD KEY \`idx_inv_tx_branch\` (\`branch_id\`, \`ingredient_id\`, \`created_at\`)'
        );
      }
      if (!(await foreignKeyExists('inventory_transactions', 'fk_inv_tx_branch'))) {
        await pool.query(
          `ALTER TABLE \`inventory_transactions\` ADD CONSTRAINT \`fk_inv_tx_branch\` FOREIGN KEY (\`branch_id\`)
             REFERENCES \`branches\` (\`id\`) ON UPDATE CASCADE ON DELETE RESTRICT`
        );
        console.log('  + เพิ่ม FK inventory_transactions.branch_id');
      }

      // 3) สถานะหมดเดิม (menus.status) -> menu_branch_sold_out ของสาขาแรก แล้วลบคอลัมน์เดิม
      if (await columnExists('menus', 'status')) {
        const autoCol = (await columnExists('menus', 'auto_sold_out')) ? 'auto_sold_out' : '0';
        const [r] = await pool.query(
          `INSERT IGNORE INTO menu_branch_sold_out (branch_id, menu_id, is_auto)
           SELECT ?, id, ${autoCol} FROM menus WHERE status = 'sold_out'`,
          [firstId]
        );
        console.log(`  + ย้ายเมนูที่หมด ${r.affectedRows} รายการไปสาขาแรก`);
        if (await indexExists('menus', 'idx_menus_status')) await pool.query('ALTER TABLE \`menus\` DROP INDEX \`idx_menus_status\`');
        if (autoCol !== '0') await pool.query('ALTER TABLE \`menus\` DROP COLUMN \`auto_sold_out\`');
        await pool.query('ALTER TABLE \`menus\` DROP COLUMN \`status\`');
        console.log('  - ลบ menus.status, menus.auto_sold_out');
      }

      // 4) สถานะเมนูตามยอดวัตถุดิบของแต่ละสาขา (สาขาอื่นยังไม่มีวัตถุดิบ -> เมนูที่มีสูตรเป็น "หมด" จนกว่าจะรับเข้า)
      const { changes } = await sync();
      const n = (soldOut) => changes.filter((c) => c.soldOut === soldOut).length;
      console.log(`  สถานะเมนูตามวัตถุดิบ: ตั้งเป็นหมด ${n(true)}, เปิดขายคืน ${n(false)} (นับรายสาขา)`);
    },
  },
  {
    name: 'Phase 9.4 ตั้งค่าต่อสาขา: branches.promptpay_id / vat_enabled / vat_rate (NULL = ใช้ค่าของร้าน)',
    async run() {
      if (!(await columnExists('branches', 'promptpay_id'))) {
        await pool.query(
          "ALTER TABLE \`branches\` ADD COLUMN \`promptpay_id\` VARCHAR(20) NULL COMMENT 'PromptPay ของสาขา (NULL = ใช้ของร้าน)' AFTER \`phone\`"
        );
        console.log('  + เพิ่ม branches.promptpay_id');
      }
      if (!(await columnExists('branches', 'vat_enabled'))) {
        await pool.query(
          "ALTER TABLE \`branches\` ADD COLUMN \`vat_enabled\` TINYINT(1) NULL COMMENT 'VAT ของสาขา 1/0 (NULL = ใช้ค่าของร้าน)' AFTER \`promptpay_id\`"
        );
        console.log('  + เพิ่ม branches.vat_enabled');
      }
      if (!(await columnExists('branches', 'vat_rate'))) {
        await pool.query(
          "ALTER TABLE \`branches\` ADD COLUMN \`vat_rate\` DECIMAL(5,2) NULL COMMENT 'อัตรา VAT ของสาขา (NULL = ใช้ค่าของร้าน)' AFTER \`vat_enabled\`"
        );
        console.log('  + เพิ่ม branches.vat_rate');
      }
      if (!(await checkExists('branches', 'chk_branches_vat_rate'))) {
        await pool.query(
          'ALTER TABLE \`branches\` ADD CONSTRAINT \`chk_branches_vat_rate\` CHECK (\`vat_rate\` IS NULL OR (\`vat_rate\` > 0 AND \`vat_rate\` <= 30))'
        );
      }
    },
  },
];

(async () => {
  try {
    console.log(`> Migrating database "${env.db.database}"`);
    for (const m of MIGRATIONS) {
      console.log(`• ${m.name}`);
      await m.run();
    }
    console.log('> Done');
  } catch (err) {
    console.error('✖ Migration failed:', err.code || '', err.sqlMessage || err.message);
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
})();
