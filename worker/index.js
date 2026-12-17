const json = (data, status = 200, origin = "*") =>
  new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "Access-Control-Allow-Origin": origin,
      "Access-Control-Allow-Methods": "GET, POST, PATCH, DELETE, OPTIONS",
      "Access-Control-Allow-Headers":
        "Content-Type, Authorization, X-Setup-Key"
    }
  });

const enc = new TextEncoder();

const b64 = (bytes) =>
  btoa(String.fromCharCode(...new Uint8Array(bytes)))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");

const unb64 = (value) => {
  const s = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded = s + "=".repeat((4 - s.length % 4) % 4);
  return Uint8Array.from(atob(padded), c => c.charCodeAt(0));
};

const randomId = () => crypto.randomUUID();
const now = () => new Date().toISOString();

const safeEqual = (a, b) => {
  if (typeof a !== "string" || typeof b !== "string") return false;
  if (a.length !== b.length) return false;

  let result = 0;
  for (let i = 0; i < a.length; i++) {
    result |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return result === 0;
};

async function hashPassword(password, salt) {
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(password),
    "PBKDF2",
    false,
    ["deriveBits"]
  );

  const bits = await crypto.subtle.deriveBits(
    {
      name: "PBKDF2",
      salt: enc.encode(salt),
      iterations: 100000,
      hash: "SHA-256"
    },
    key,
    256
  );

  return b64(bits);
}

async function createToken(user, secret) {
  const header = b64(enc.encode(JSON.stringify({
    alg: "HS256",
    typ: "JWT"
  })));

  const payload = b64(enc.encode(JSON.stringify({
    sub: user.id,
    email: user.email,
    role: user.role,
    exp: Math.floor(Date.now() / 1000) + 60 * 60 * 24 * 7
  })));

  const data = `${header}.${payload}`;

  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );

  const signature = await crypto.subtle.sign(
    "HMAC",
    key,
    enc.encode(data)
  );

  return `${data}.${b64(signature)}`;
}

async function verifyToken(token, secret) {
  try {
    if (!secret || typeof token !== "string") return null;

    const parts = token.split(".");
    if (parts.length !== 3) return null;

    const data = `${parts[0]}.${parts[1]}`;

    const key = await crypto.subtle.importKey(
      "raw",
      enc.encode(secret),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["verify"]
    );

    const valid = await crypto.subtle.verify(
      "HMAC",
      key,
      unb64(parts[2]),
      enc.encode(data)
    );

    if (!valid) return null;

    const payload = JSON.parse(
      new TextDecoder().decode(unb64(parts[1]))
    );

    if (!payload.exp || payload.exp < Date.now() / 1000) {
      return null;
    }

    return payload;
  } catch {
    return null;
  }
}

async function body(request) {
  try {
    return await request.json();
  } catch {
    return {};
  }
}

const getBearer = (request) => {
  const value = request.headers.get("Authorization") || "";
  return value.startsWith("Bearer ") ? value.slice(7) : "";
};

async function requireUser(request, env) {
  const token = getBearer(request);
  if (!token) return null;

  const payload = await verifyToken(token, env.JWT_SECRET);
  if (!payload) return null;

  return await env.DB.prepare(`
    SELECT id,name,email,phone,role,created_at,profile_image,cover_image
    FROM users
    WHERE id=?
  `).bind(payload.sub).first();
}

async function requireAdmin(request, env) {
  const user = await requireUser(request, env);
  return user && user.role === "admin" ? user : null;
}

const slugify = (value) =>
  String(value || "")
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

const parseJSON = (value, fallback = []) => {
  try {
    return value ? JSON.parse(value) : fallback;
  } catch {
    return fallback;
  }
};

async function addHistory(
  env,
  orderId,
  oldStatus,
  newStatus,
  userId,
  role,
  note = ""
) {
  await env.DB.prepare(`
    INSERT INTO order_status_history
    (id,order_id,old_status,new_status,changed_by,changed_by_role,note,created_at)
    VALUES(?,?,?,?,?,?,?,?)
  `).bind(
    randomId(),
    orderId,
    oldStatus || "",
    newStatus,
    userId || "system",
    role || "system",
    note,
    now()
  ).run();
}

async function notifyAdmin(
  env,
  type,
  title,
  message,
  relatedId = ""
) {
  await env.DB.prepare(`
    INSERT INTO admin_notifications
    (id,type,title,message,related_id,is_read,created_at)
    VALUES(?,?,?,?,?,0,?)
  `).bind(
    randomId(),
    type,
    title,
    message,
    relatedId,
    now()
  ).run();
}

function productOutput(row) {
  if (!row) return null;

  return {
    ...row,
    images: parseJSON(row.images_json),
    sizes: parseJSON(row.sizes_json),
    colors: parseJSON(row.colors_json),
    is_featured: Boolean(row.is_featured),
    active: Boolean(row.active)
  };
}


// ======================================
// PRODUCT VARIANT HELPERS
// ======================================

function normalizeVariants(input, existingVariants = []) {
  if (!Array.isArray(input)) {
    throw new Error("Variants must be an array");
  }

  const existingMap = new Map(
    existingVariants.map(item => [
      `${String(item.size).toLowerCase()}::${String(item.color).toLowerCase()}`,
      item
    ])
  );

  const comboSeen = new Set();
  const skuSeen = new Set();

  return input.map(item => {
    if (!item || typeof item !== "object") {
      throw new Error("Invalid variant data");
    }

    const size = String(item.size || "").trim();
    const color = String(item.color || "").trim();
    const stock = Number(item.stock);

    const price =
      item.price === null ||
      item.price === undefined ||
      item.price === ""
        ? null
        : Number(item.price);

    if (!size || !color) {
      throw new Error("Every variant needs a size and color");
    }

    if (size.length > 60 || color.length > 60) {
      throw new Error("Size or color is too long");
    }

    if (!Number.isSafeInteger(stock) || stock < 0) {
      throw new Error("Variant stock must be a non-negative whole number");
    }

    if (
      price !== null &&
      (!Number.isFinite(price) || price < 0)
    ) {
      throw new Error("Invalid variant price");
    }

    const combo =
      `${size.toLowerCase()}::${color.toLowerCase()}`;

    if (comboSeen.has(combo)) {
      throw new Error("Duplicate size and color combination");
    }

    comboSeen.add(combo);

    const old = existingMap.get(combo);

    const sku = String(item.sku || old?.sku || "")
      .trim()
      .toUpperCase();

    if (sku) {
      if (skuSeen.has(sku)) {
        throw new Error("Duplicate variant SKU");
      }
      skuSeen.add(sku);
    }

    return {
      id: old?.id || item.id || randomId(),
      sku,
      size,
      color,
      stock,
      price,
      is_active: item.is_active === false ? 0 : 1
    };
  });
}

function makeVariantSku(productSku, productId, size, color) {
  const base = String(
    productSku || `NR-${productId.slice(0, 8)}`
  )
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9-]+/g, "-");

  const cleanSize = String(size)
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9-]+/g, "-");

  const cleanColor = String(color)
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9-]+/g, "-");

  return `${base}-${cleanSize}-${cleanColor}`;
}

async function saveProductVariants(
  env,
  productId,
  variants,
  productSku = ""
) {
  const existingResult = await env.DB.prepare(`
    SELECT *
    FROM product_variants
    WHERE product_id=?
  `).bind(productId).all();

  const existingVariants = existingResult.results || [];

  const cleanVariants = normalizeVariants(
    variants,
    existingVariants
  );

  const statements = [];
  const activeIds = new Set();
  const skuSet = new Set();

  for (const variant of cleanVariants) {
    activeIds.add(variant.id);

    const sku = variant.sku ||
      makeVariantSku(
        productSku,
        productId,
        variant.size,
        variant.color
      );

    if (skuSet.has(sku)) {
      throw new Error(`Duplicate variant SKU: ${sku}`);
    }

    skuSet.add(sku);

    const duplicate = await env.DB.prepare(`
      SELECT id
      FROM product_variants
      WHERE sku=? AND id!=?
    `).bind(sku, variant.id).first();

    if (duplicate) {
      throw new Error(`Variant SKU already exists: ${sku}`);
    }

    const old = existingVariants.find(
      item => item.id === variant.id
    );

    if (old) {
      statements.push(
        env.DB.prepare(`
          UPDATE product_variants SET
            sku=?,
            size=?,
            color=?,
            stock=?,
            price=?,
            is_active=?,
            updated_at=?
          WHERE id=? AND product_id=?
        `).bind(
          sku,
          variant.size,
          variant.color,
          variant.stock,
          variant.price,
          variant.is_active,
          now(),
          variant.id,
          productId
        )
      );
    } else {
      statements.push(
        env.DB.prepare(`
          INSERT INTO product_variants
          (id,product_id,sku,size,color,stock,price,is_active,created_at,updated_at)
          VALUES(?,?,?,?,?,?,?,?,?,?)
        `).bind(
          variant.id,
          productId,
          sku,
          variant.size,
          variant.color,
          variant.stock,
          variant.price,
          variant.is_active,
          now(),
          now()
        )
      );
    }
  }

  // Preserve old variants for existing order references.
  // Removed combinations are made inactive, not deleted.
  for (const old of existingVariants) {
    if (!activeIds.has(old.id)) {
      statements.push(
        env.DB.prepare(`
          UPDATE product_variants
          SET is_active=0,stock=0,updated_at=?
          WHERE id=? AND product_id=?
        `).bind(
          now(),
          old.id,
          productId
        )
      );
    }
  }

  if (statements.length) {
    await env.DB.batch(statements);
  }

  const totalStock = cleanVariants
    .filter(item => item.is_active === 1)
    .reduce((sum, item) => sum + item.stock, 0);

  await env.DB.prepare(`
    UPDATE products
    SET stock=?
    WHERE id=?
  `).bind(totalStock, productId).run();

  return {
    count: cleanVariants.filter(item => item.is_active === 1).length,
    stock: totalStock
  };
}

async function getProductVariants(env, productId) {
  const result = await env.DB.prepare(`
    SELECT id,product_id,sku,size,color,stock,price,is_active
    FROM product_variants
    WHERE product_id=?
    ORDER BY size,color
  `).bind(productId).all();

  return result.results || [];
}
async function ensureOrderReviewsTable(env) {
  await env.DB.prepare(`
    CREATE TABLE IF NOT EXISTS order_reviews (
      id TEXT PRIMARY KEY, order_id TEXT NOT NULL UNIQUE, user_id TEXT NOT NULL,
      rating INTEGER NOT NULL CHECK(rating BETWEEN 1 AND 5),
      feedback TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL
    )
  `).run();
}

async function ensureLoyaltyTables(env) {
  await env.DB.prepare(`
    CREATE TABLE IF NOT EXISTS loyalty_transactions (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      order_id TEXT NOT NULL UNIQUE,
      points INTEGER NOT NULL DEFAULT 0,
      order_total REAL NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    )
  `).run();
  await env.DB.prepare(`
    CREATE TABLE IF NOT EXISTS loyalty_redemptions (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      order_id TEXT NOT NULL UNIQUE,
      points INTEGER NOT NULL,
      discount_amount REAL NOT NULL,
      created_at TEXT NOT NULL
    )
  `).run();
  await env.DB.prepare(`
    CREATE TABLE IF NOT EXISTS loyalty_adjustments (
      id TEXT PRIMARY KEY,user_id TEXT NOT NULL,points_delta INTEGER NOT NULL,
      reason TEXT NOT NULL,admin_id TEXT NOT NULL,created_at TEXT NOT NULL
    )
  `).run();
  // Additive columns keep older orders compatible.
  await env.DB.prepare("ALTER TABLE orders ADD COLUMN loyalty_points_used INTEGER NOT NULL DEFAULT 0").run().catch(()=>{});
  await env.DB.prepare("ALTER TABLE orders ADD COLUMN loyalty_discount REAL NOT NULL DEFAULT 0").run().catch(()=>{});
  // Backfill existing delivered orders once.
  await env.DB.prepare(`
    INSERT OR IGNORE INTO loyalty_transactions
      (id,user_id,order_id,points,order_total,created_at)
    SELECT lower(hex(randomblob(16))),o.user_id,o.id,
      CAST(MAX(0,CAST(o.total AS REAL))/100 AS INTEGER),
      MAX(0,CAST(o.total AS REAL)),o.created_at
    FROM orders o
    WHERE LOWER(o.status)='delivered' AND o.user_id IS NOT NULL
      AND CAST(o.total AS REAL)>=100
  `).run();
}
const loyaltyLevel = (amount) => {
  const value=Number(amount||0);
  if(value>=75000)return "Platinum";
  if(value>=25000)return "Gold";
  if(value>=5000)return "Silver";
  return "Starter";
};

async function handle(request, env) {
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, "") || "/";
  const method = request.method.toUpperCase();
  const origin = env.ALLOWED_ORIGIN || "*";

  if (method === "OPTIONS") {
    return new Response(null, {
      status: 204,
      headers: {
        "Access-Control-Allow-Origin": origin,
        "Access-Control-Allow-Methods": "GET, POST, PATCH, DELETE, OPTIONS",
        "Access-Control-Allow-Headers":
          "Content-Type, Authorization, X-Setup-Key"
      }
    });
  }

  if (!env.DB) {
    return json({ error: "Database binding DB missing" }, 500, origin);
  }

  if (!env.JWT_SECRET) {
    return json({ error: "JWT_SECRET missing" }, 500, origin);
  }

  try {
    // ORDER HISTORY ARCHIVE TABLE
    await env.DB.prepare(`
      CREATE TABLE IF NOT EXISTS order_archives (
        order_id TEXT PRIMARY KEY,
        archived_at TEXT NOT NULL,
        archived_by TEXT NOT NULL
      )
    `).run();

    // PROFILE PHOTO COLUMN (safe one-time D1 migration)
    const userColumns = await env.DB.prepare("PRAGMA table_info(users)").all();
    if (!(userColumns.results || []).some(column => column.name === "profile_image")) {
      await env.DB.prepare("ALTER TABLE users ADD COLUMN profile_image TEXT").run();
    }

    // PROFILE COVER COLUMN (safe one-time D1 migration)
    const coverColumns = await env.DB.prepare("PRAGMA table_info(users)").all();
    if (!(coverColumns.results || []).some(column => column.name === "cover_image")) {
      await env.DB.prepare("ALTER TABLE users ADD COLUMN cover_image TEXT").run();
    }

    // HEALTH
    if (path === "/api/health" && method === "GET") {
      return json({ ok: true, service: "NOORAA API" }, 200, origin);
    }

    // DATABASE CHECK
    if (path === "/api/db-check" && method === "GET") {
      const admin = await requireAdmin(request, env);
      if (!admin) {
        return json({ error: "Admin access required" }, 403, origin);
      }
      const result = await env.DB.prepare(`
        SELECT name
        FROM sqlite_master
        WHERE type='table'
        ORDER BY name
      `).all();

      return json({
        ok: true,
        tables: result.results
      }, 200, origin);
    }

    // FIRST ADMIN SETUP
    if (path === "/api/setup-admin" && method === "POST") {
      const setupKey = request.headers.get("X-Setup-Key");

      if (
        !env.ADMIN_SETUP_KEY ||
        !safeEqual(setupKey, env.ADMIN_SETUP_KEY)
      ) {
        return json({ error: "Invalid setup key" }, 403, origin);
      }

      const data = await body(request);
      const name = String(data.name || "").trim();
      const email = String(data.email || "").trim().toLowerCase();
      const password = String(data.password || "");

      if (!name || !email || password.length < 12) {
        return json({
          error: "Name, email and password of at least 12 characters required"
        }, 400, origin);
      }

      const existingAdmin = await env.DB.prepare(`
        SELECT id FROM users WHERE role='admin' LIMIT 1
      `).first();

      if (existingAdmin) {
        return json({ error: "Admin already exists" }, 409, origin);
      }

      const existingEmail = await env.DB.prepare(`
        SELECT id FROM users WHERE email=?
      `).bind(email).first();

      if (existingEmail) {
        return json({ error: "Email already registered" }, 409, origin);
      }

      const salt = b64(
        crypto.getRandomValues(new Uint8Array(16))
      );

      const passwordHash = await hashPassword(password, salt);
      const id = randomId();

      await env.DB.prepare(`
        INSERT INTO users
        (id,name,email,phone,password_hash,password_salt,role,created_at)
        VALUES(?,?,?,?,?,?,?,?)
      `).bind(
        id,
        name,
        email,
        "",
        passwordHash,
        salt,
        "admin",
        now()
      ).run();

      return json({
        ok: true,
        message: "Admin created"
      }, 201, origin);
    }

    // REGISTER
    if (path === "/api/register" && method === "POST") {
      const data = await body(request);

      const name = String(data.name || "").trim();
      const email = String(data.email || "").trim().toLowerCase();
      const phone = String(data.phone || "").trim();
      const password = String(data.password || "");

      if (!name || !email || password.length < 8) {
        return json({
          error: "Name, valid email and password of at least 8 characters required"
        }, 400, origin);
      }

      const existing = await env.DB.prepare(`
        SELECT id FROM users WHERE email=?
      `).bind(email).first();

      if (existing) {
        return json({ error: "Email already registered" }, 409, origin);
      }

      const salt = b64(
        crypto.getRandomValues(new Uint8Array(16))
      );

      const passwordHash = await hashPassword(password, salt);
      const id = randomId();

      await env.DB.prepare(`
        INSERT INTO users
        (id,name,email,phone,password_hash,password_salt,role,created_at)
        VALUES(?,?,?,?,?,?,?,?)
      `).bind(
        id,
        name,
        email,
        phone,
        passwordHash,
        salt,
        "customer",
        now()
      ).run();

      const user = {
        id,
        name,
        email,
        phone,
        role: "customer"
      };

      try {
        await notifyAdmin(
          env,
          "new_customer",
          "New Customer Registered",
          name + " (" + email + ") created a NOORAA account.",
          id
        );
      } catch (notificationError) {
        console.error("Customer registration notification failed:", notificationError);
      }

      return json({
        ok: true,
        token: await createToken(user, env.JWT_SECRET),
        user
      }, 201, origin);
    }

    // LOGIN
    if (path === "/api/login" && method === "POST") {
      const data = await body(request);

      const email = String(data.email || "").trim().toLowerCase();
      const password = String(data.password || "");

      const user = await env.DB.prepare(`
        SELECT * FROM users WHERE email=?
      `).bind(email).first();

      if (!user) {
        return json({
          error: "Invalid email or password"
        }, 401, origin);
      }

      const passwordHash = await hashPassword(
        password,
        user.password_salt
      );

      if (!safeEqual(passwordHash, user.password_hash)) {
        return json({
          error: "Invalid email or password"
        }, 401, origin);
      }

      const publicUser = {
        id: user.id,
        name: user.name,
        email: user.email,
        phone: user.phone,
        role: user.role
      };

      return json({
        ok: true,
        token: await createToken(publicUser, env.JWT_SECRET),
        user: publicUser
      }, 200, origin);
    }

    // CHANGE PASSWORD — verify the current password before updating credentials
    if (path === "/api/change-password" && method === "POST") {
      const user = await requireUser(request, env);
      if (!user) return json({ error: "Unauthorized" }, 401, origin);
      const data = await body(request);
      const currentPassword = String(data.current_password || "");
      const newPassword = String(data.new_password || "");
      if (!currentPassword || !newPassword) {
        return json({ error: "Current and new passwords are required" }, 400, origin);
      }
      if (newPassword.length < 8 || newPassword.length > 128) {
        return json({ error: "New password must be 8 to 128 characters" }, 400, origin);
      }
      const credentials = await env.DB.prepare(
        "SELECT password_hash,password_salt FROM users WHERE id=?"
      ).bind(user.id).first();
      if (!credentials) return json({ error: "Account not found" }, 404, origin);
      const currentHash = await hashPassword(currentPassword, credentials.password_salt);
      if (!safeEqual(currentHash, credentials.password_hash)) {
        return json({ error: "Current password is incorrect" }, 400, origin);
      }
      if (safeEqual(await hashPassword(newPassword, credentials.password_salt), credentials.password_hash)) {
        return json({ error: "Choose a password different from your current password" }, 400, origin);
      }
      const newSalt = b64(crypto.getRandomValues(new Uint8Array(16)));
      const newHash = await hashPassword(newPassword, newSalt);
      await env.DB.prepare(
        "UPDATE users SET password_hash=?,password_salt=? WHERE id=?"
      ).bind(newHash, newSalt, user.id).run();
      return json({ ok: true, message: "Password updated successfully" }, 200, origin);
    }

    // CUSTOMER LOYALTY TRANSACTION HISTORY
    if (path === "/api/loyalty/history" && method === "GET") {
      const user=await requireUser(request,env);
      if(!user)return json({error:"Unauthorized"},401,origin);
      await ensureLoyaltyTables(env);
      const rows=await env.DB.prepare(`
        SELECT * FROM (
          SELECT 'earned' AS type,lt.points,0 AS discount_amount,lt.order_total,
            lt.order_id,o.order_code,lt.created_at
          FROM loyalty_transactions lt
          LEFT JOIN orders o ON o.id=lt.order_id
          WHERE lt.user_id=?
          UNION ALL
          SELECT 'redeemed' AS type,-lr.points AS points,lr.discount_amount,0 AS order_total,
            lr.order_id,o.order_code,lr.created_at
          FROM loyalty_redemptions lr
          LEFT JOIN orders o ON o.id=lr.order_id
          WHERE lr.user_id=?
          UNION ALL
          SELECT 'adjustment' AS type,la.points_delta AS points,0 AS discount_amount,0 AS order_total,
            NULL AS order_id,'Admin adjustment' AS order_code,la.created_at
          FROM loyalty_adjustments la WHERE la.user_id=?
        ) history ORDER BY created_at DESC LIMIT 50
      `).bind(user.id,user.id,user.id).all();
      return json({transactions:rows.results||[]},200,origin);
    }

    // CUSTOMER LOYALTY WALLET
    if (path === "/api/loyalty/me" && method === "GET") {
      const user = await requireUser(request, env);
      if (!user) return json({ error: "Unauthorized" }, 401, origin);
      await ensureLoyaltyTables(env);
      const summary = await env.DB.prepare(`
        SELECT
          COALESCE((SELECT SUM(points) FROM loyalty_transactions WHERE user_id=?),0) AS points_earned,
          COALESCE((SELECT SUM(points) FROM loyalty_redemptions WHERE user_id=?),0) AS points_redeemed,
          COALESCE((SELECT SUM(points_delta) FROM loyalty_adjustments WHERE user_id=?),0) AS points_adjusted
      `).bind(user.id,user.id,user.id).first();
      const lifetime = await env.DB.prepare(`
        SELECT COALESCE(SUM(total),0) AS lifetime_value,COUNT(*) AS delivered_orders
        FROM orders WHERE user_id=? AND LOWER(status)='delivered'
      `).bind(user.id).first();
      const value=Number(lifetime?.lifetime_value||0);
      const rank = await env.DB.prepare(`
        SELECT
          1 + COUNT(*) AS customer_rank,
          (SELECT COUNT(*) FROM users WHERE role='customer') AS customer_count
        FROM users u
        WHERE u.role='customer' AND u.id!=?
          AND COALESCE((SELECT SUM(o.total) FROM orders o
            WHERE o.user_id=u.id AND LOWER(o.status)='delivered'),0) > ?
      `).bind(user.id,value).first();
      const earned=Number(summary?.points_earned||0);
      const redeemed=Number(summary?.points_redeemed||0);
      const adjusted=Number(summary?.points_adjusted||0);
      return json({
        points:earned-redeemed+adjusted,
        points_earned:earned,
        points_redeemed:redeemed,
        points_adjusted:adjusted,
        lifetime_value:value,
        delivered_orders:Number(lifetime?.delivered_orders||0),
        repeat_customer:Number(lifetime?.delivered_orders||0)>=2,
        customer_rank:Number(rank?.customer_rank||1),
        customer_count:Number(rank?.customer_count||1),
        membership_level:loyaltyLevel(value),
        ranking_basis:"Delivered-order lifetime spend",
        points_rule:"1 point for every ৳100 in a delivered order"
      },200,origin);
    }

    // CURRENT USER
    if (path === "/api/me" && method === "GET") {
      const user = await requireUser(request, env);

      if (!user) {
        return json({ error: "Unauthorized" }, 401, origin);
      }

      return json({ user }, 200, origin);
    }

    // PROFILE
    if (path === "/api/profile" && method === "PATCH") {
      const user = await requireUser(request, env);

      if (!user) {
        return json({ error: "Unauthorized" }, 401, origin);
      }

      const data = await body(request);
      const name = String(data.name || "").trim();
      const phone = String(data.phone || "").trim();

      if (!name) {
        return json({ error: "Name required" }, 400, origin);
      }

      await env.DB.prepare(`
        UPDATE users SET name=?,phone=? WHERE id=?
      `).bind(name, phone, user.id).run();

      return json({ ok: true }, 200, origin);
    }

    // PROFILE PHOTO
    if (path === "/api/profile/photo" && method === "PATCH") {
      const user = await requireUser(request, env);
      if (!user) return json({ error: "Unauthorized" }, 401, origin);
      const data = await body(request);
      const photo = String(data.profile_image || "");
      if (photo && (!/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(photo) || photo.length > 240000)) {
        return json({ error: "Invalid photo. Please choose a smaller JPG, PNG or WebP image." }, 400, origin);
      }
      await env.DB.prepare("UPDATE users SET profile_image=? WHERE id=?").bind(photo || null, user.id).run();
      return json({ ok: true }, 200, origin);
    }

    // PROFILE COVER
    if (path === "/api/profile/cover" && method === "PATCH") {
      const user = await requireUser(request, env);
      if (!user) return json({ error: "Unauthorized" }, 401, origin);
      const data = await body(request);
      const cover = String(data.cover_image || "");
      if (cover && (!/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(cover) || cover.length > 240000)) {
        return json({ error: "Invalid cover photo. Please choose a smaller JPG, PNG or WebP image." }, 400, origin);
      }
      await env.DB.prepare("UPDATE users SET cover_image=? WHERE id=?").bind(cover || null, user.id).run();
      return json({ ok: true }, 200, origin);
    }

    // CHANGE PASSWORD
    if (path === "/api/password" && method === "PATCH") {
      const user = await requireUser(request, env);

      if (!user) {
        return json({ error: "Unauthorized" }, 401, origin);
      }

      const data = await body(request);
      const oldPassword = String(data.old_password || "");
      const newPassword = String(data.new_password || "");

      if (newPassword.length < 8) {
        return json({
          error: "New password must be at least 8 characters"
        }, 400, origin);
      }

      const record = await env.DB.prepare(`
        SELECT password_hash,password_salt
        FROM users WHERE id=?
      `).bind(user.id).first();

      if (!record) {
        return json({ error: "User not found" }, 404, origin);
      }

      const oldHash = await hashPassword(
        oldPassword,
        record.password_salt
      );

      if (!safeEqual(oldHash, record.password_hash)) {
        return json({
          error: "Current password is incorrect"
        }, 400, origin);
      }

      const salt = b64(
        crypto.getRandomValues(new Uint8Array(16))
      );

      const hash = await hashPassword(newPassword, salt);

      await env.DB.prepare(`
        UPDATE users
        SET password_hash=?,password_salt=?
        WHERE id=?
      `).bind(hash, salt, user.id).run();

      return json({ ok: true }, 200, origin);
    }

    // PUBLIC CATEGORIES
    if (path === "/api/categories" && method === "GET") {
      const result = await env.DB.prepare(`
        SELECT id,name_en,name_bn,slug
        FROM categories
        WHERE is_active=1
        ORDER BY name_en
      `).all();

      return json({
        categories: result.results
      }, 200, origin);
    }

    // PUBLIC PRODUCTS + FILTERS
    if (path === "/api/products" && method === "GET") {
      const q = (url.searchParams.get("q") || "").trim();
      const category = url.searchParams.get("category") || "";
      const gender = url.searchParams.get("gender") || "";
      const brand = url.searchParams.get("brand") || "";
      const color = url.searchParams.get("color") || "";
      const size = url.searchParams.get("size") || "";

      const minPrice = Math.max(
        0,
        Number(url.searchParams.get("min_price") || 0)
      );

      const maxPrice = Math.max(
        minPrice,
        Number(url.searchParams.get("max_price") || 999999999)
      );

      const sale = url.searchParams.get("sale") === "1";
      const stock = url.searchParams.get("stock") === "1";
      const sort = url.searchParams.get("sort") || "newest";

      let sql = `
        SELECT p.*,c.name_en AS category_name_en,
               c.name_bn AS category_name_bn
        FROM products p
        LEFT JOIN categories c ON c.id=p.category_id
        WHERE p.status='published'
          AND p.active=1
          AND p.stock>=?
          AND p.price>=?
          AND p.price<=?
      `;

      const values = [
        stock ? 1 : 0,
        minPrice,
        maxPrice
      ];

      if (q) {
        sql += `
          AND (
            p.name_en LIKE ?
            OR p.name_bn LIKE ?
            OR p.brand LIKE ?
            OR p.sku LIKE ?
          )
        `;

        values.push(
          `%${q}%`,
          `%${q}%`,
          `%${q}%`,
          `%${q}%`
        );
      }

      if (category) {
        sql += " AND (p.category_id=? OR c.slug=?)";
        values.push(category, category);
      }

      if (gender) {
        sql += " AND p.gender=?";
        values.push(gender);
      }

      if (brand) {
        sql += " AND p.brand=?";
        values.push(brand);
      }

      if (sale) {
        sql += " AND p.compare_price>p.price";
      }

      if (color) {
        sql += " AND LOWER(p.colors_json) LIKE LOWER(?)";
        values.push('%"' + color + '"%');
      }

      if (size) {
        sql += " AND LOWER(p.sizes_json) LIKE LOWER(?)";
        values.push('%"' + size + '"%');
      }

      if (sort === "price_low") {
        sql += " ORDER BY p.price ASC";
      } else if (sort === "price_high") {
        sql += " ORDER BY p.price DESC";
      } else if (sort === "name") {
        sql += " ORDER BY p.name_en ASC";
      } else {
        sql += " ORDER BY p.created_at DESC";
      }

      sql += " LIMIT 100";

      const result = await env.DB.prepare(sql)
        .bind(...values)
        .all();

      const products = (result.results || []).map(row => ({
        ...productOutput(row),
        sku: row.sku || "",
        variants: [],
        variant_count: 0,
        variant_stock: 0
      }));

      return json({ products }, 200, origin);
    }

    // PRODUCT DETAILS
    const productDetailMatch =
      path.match(/^\/api\/products\/([^/]+)$/);

    if (productDetailMatch && method === "GET") {
      const product = await env.DB.prepare(`
        SELECT p.*,c.name_en AS category_name_en,
               c.name_bn AS category_name_bn
        FROM products p
        LEFT JOIN categories c ON c.id=p.category_id
        WHERE p.id=?
          AND p.status='published'
          AND p.active=1
      `).bind(productDetailMatch[1]).first();

      if (!product) {
        return json({ error: "Product not found" }, 404, origin);
      }

      return json({
        product: {
          ...productOutput(product),
          sku: product.sku || "",
          variants: [],
          variant_count: 0,
          variant_stock: 0
        }
      }, 200, origin);
    }
        // CUSTOMER ADDRESSES
    if (path === "/api/addresses" && method === "GET") {
      const user = await requireUser(request, env);

      if (!user) {
        return json({ error: "Unauthorized" }, 401, origin);
      }

      const result = await env.DB.prepare(`
        SELECT *
        FROM customer_addresses
        WHERE user_id=?
        ORDER BY is_default DESC,created_at DESC
      `).bind(user.id).all();

      return json({
        addresses: result.results
      }, 200, origin);
    }

    if (path === "/api/addresses" && method === "POST") {
      const user = await requireUser(request, env);

      if (!user) {
        return json({ error: "Unauthorized" }, 401, origin);
      }

      const data = await body(request);

      const customerName = String(data.customer_name || "").trim();
      const phone = String(data.phone || "").trim();
      const address = String(data.address || "").trim();

      if (!customerName || !phone || !address) {
        return json({
          error: "Name, phone and address required"
        }, 400, origin);
      }

      const id = randomId();

      const statements = [];

      if (data.is_default) {
        statements.push(
          env.DB.prepare(`
            UPDATE customer_addresses
            SET is_default=0
            WHERE user_id=?
          `).bind(user.id)
        );
      }

      statements.push(
        env.DB.prepare(`
          INSERT INTO customer_addresses
          (id,user_id,label,customer_name,phone,district,address,is_default,created_at)
          VALUES(?,?,?,?,?,?,?,?,?)
        `).bind(
          id,
          user.id,
          String(data.label || "Home"),
          customerName,
          phone,
          String(data.district || ""),
          address,
          data.is_default ? 1 : 0,
          now()
        )
      );

      await env.DB.batch(statements);

      return json({ ok: true, id }, 201, origin);
    }

    const addressMatch =
      path.match(/^\/api\/addresses\/([^/]+)$/);

    if (addressMatch && method === "PATCH") {
      const user = await requireUser(request, env);

      if (!user) {
        return json({ error: "Unauthorized" }, 401, origin);
      }

      const data = await body(request);
      const id = addressMatch[1];

      const statements = [];

      if (data.is_default) {
        statements.push(
          env.DB.prepare(`
            UPDATE customer_addresses
            SET is_default=0
            WHERE user_id=?
              AND EXISTS (
                SELECT 1 FROM customer_addresses
                WHERE id=? AND user_id=?
              )
          `).bind(user.id, id, user.id)
        );
      }

      statements.push(
        env.DB.prepare(`
          UPDATE customer_addresses
          SET label=?,
              customer_name=?,
              phone=?,
              district=?,
              address=?,
              is_default=?
          WHERE id=? AND user_id=?
        `).bind(
          String(data.label || "Home"),
          String(data.customer_name || ""),
          String(data.phone || ""),
          String(data.district || ""),
          String(data.address || ""),
          data.is_default ? 1 : 0,
          id,
          user.id
        )
      );

      const results = await env.DB.batch(statements);
      const updateResult = results[results.length - 1];

      if (!updateResult.meta.changes) {
        return json({ error: "Address not found" }, 404, origin);
      }

      return json({ ok: true }, 200, origin);
    }

    if (addressMatch && method === "DELETE") {
      const user = await requireUser(request, env);

      if (!user) {
        return json({ error: "Unauthorized" }, 401, origin);
      }

      await env.DB.prepare(`
        DELETE FROM customer_addresses
        WHERE id=? AND user_id=?
      `).bind(addressMatch[1], user.id).run();

      return json({ ok: true }, 200, origin);
    }

    // WISHLIST
    if (path === "/api/wishlist" && method === "GET") {
      const user = await requireUser(request, env);

      if (!user) {
        return json({ error: "Unauthorized" }, 401, origin);
      }

      const result = await env.DB.prepare(`
        SELECT p.*
        FROM wishlist w
        JOIN products p ON p.id=w.product_id
        WHERE w.user_id=?
        ORDER BY p.created_at DESC
      `).bind(user.id).all();

      return json({
        products: result.results.map(productOutput)
      }, 200, origin);
    }

    if (path === "/api/wishlist" && method === "POST") {
      const user = await requireUser(request, env);

      if (!user) {
        return json({ error: "Unauthorized" }, 401, origin);
      }

      const data = await body(request);
      const productId = String(data.product_id || "");

      if (!productId) {
        return json({ error: "Product ID required" }, 400, origin);
      }

      const product = await env.DB.prepare(`
        SELECT id
        FROM products
        WHERE id=? AND status='published' AND active=1
      `).bind(productId).first();

      if (!product) {
        return json({ error: "Product not found" }, 404, origin);
      }

      await env.DB.prepare(`
        INSERT OR IGNORE INTO wishlist(user_id,product_id)
        VALUES(?,?)
      `).bind(user.id, productId).run();

      return json({ ok: true }, 201, origin);
    }

    const wishlistMatch =
      path.match(/^\/api\/wishlist\/([^/]+)$/);

    if (wishlistMatch && method === "DELETE") {
      const user = await requireUser(request, env);

      if (!user) {
        return json({ error: "Unauthorized" }, 401, origin);
      }

      await env.DB.prepare(`
        DELETE FROM wishlist
        WHERE user_id=? AND product_id=?
      `).bind(user.id, wishlistMatch[1]).run();

      return json({ ok: true }, 200, origin);
    }

    // CREATE ORDER
    if (path === "/api/orders" && method === "POST") {
      const user = await requireUser(request, env);

      if (!user) {
        return json({ error: "Unauthorized" }, 401, origin);
      }

      await ensureLoyaltyTables(env);
      const data = await body(request);
      const items = Array.isArray(data.items) ? data.items : [];

      if (!items.length || items.length > 50) {
        return json({
          error: "Cart is empty or contains too many items"
        }, 400, origin);
      }

      const customerName =
        String(data.customer_name || user.name || "").trim();

      const phone =
        String(data.phone || user.phone || "").trim();

      const address = String(data.address || "").trim();
      const district = String(data.district || "").trim();

      const payment =
        String(data.payment_method || "cod").toLowerCase();

      if (!customerName || !phone || !address) {
        return json({
          error: "Delivery name, phone and address required"
        }, 400, origin);
      }

      if (!["cod", "bkash", "nagad"].includes(payment)) {
        return json({
          error: "Invalid payment method"
        }, 400, origin);
      }

      const itemMap = new Map();

      // Validate products and selected variants.
      for (const item of items) {
        const quantity = Number(item.quantity);

        if (
          !Number.isSafeInteger(quantity) ||
          quantity < 1 ||
          quantity > 20
        ) {
          return json({
            error: "Invalid product quantity"
          }, 400, origin);
        }

        const productId = String(item.product_id || "");

        if (!productId) {
          return json({ error: "Invalid product" }, 400, origin);
        }

        const product = await env.DB.prepare(`
          SELECT id,sku,name_en,name_bn,price,sale_price,stock,
                 sizes_json,colors_json,status,active
          FROM products
          WHERE id=?
        `).bind(productId).first();

        if (
          !product ||
          product.status !== "published" ||
          Number(product.active) !== 1
        ) {
          return json({
            error: "Product unavailable",
            product_id: productId
          }, 400, origin);
        }

        const size = String(item.selected_size || "").trim();
        const color = String(item.selected_color || "").trim();
        const sizes = parseJSON(product.sizes_json);
        const colors = parseJSON(product.colors_json);
        const unitPrice = Number(product.sale_price || product.price);

        if (sizes.length && !sizes.some(value => String(value).toLowerCase() === size.toLowerCase())) {
          return json({ error: "Please select a valid size", product_id: productId }, 400, origin);
        }
        if (colors.length && !colors.some(value => String(value).toLowerCase() === color.toLowerCase())) {
          return json({ error: "Please select a valid color", product_id: productId }, 400, origin);
        }
        if (Number(product.stock) < quantity) {
          return json({ error: "Insufficient product stock", product_id: productId, available_stock: product.stock }, 400, origin);
        }

        if (!Number.isFinite(unitPrice) || unitPrice < 0) {
          return json({
            error: "Invalid product price"
          }, 400, origin);
        }

        const key = productId + "::" + size.toLowerCase() + "::" + color.toLowerCase();
        const existingItem = itemMap.get(key);
        if (existingItem) {
          existingItem.quantity += quantity;
        } else {
          itemMap.set(key, { product, quantity, size, color, unitPrice });
        }
      }

      const cleanItems = [...itemMap.values()];
      let subtotal = 0;
      const stockTotals = new Map();

      for (const item of cleanItems) {
        const totalForProduct = (stockTotals.get(item.product.id)?.quantity || 0) + item.quantity;
        stockTotals.set(item.product.id, { product: item.product, quantity: totalForProduct });
        subtotal += item.unitPrice * item.quantity;
      }

      for (const entry of stockTotals.values()) {
        if (entry.quantity > 20) {
          return json({ error: "Maximum quantity is 20 per product" }, 400, origin);
        }
        if (Number(entry.product.stock) < entry.quantity) {
          return json({ error: "Insufficient product stock", product_id: entry.product.id, available_stock: entry.product.stock }, 400, origin);
        }
      }

      // Loyalty redemption is verified against the customer's server-side balance.
      const loyaltyPointsRequested=Number(data.loyalty_points||0);
      let loyaltyDiscount=0;
      if(loyaltyPointsRequested!==0){
        if(!Number.isSafeInteger(loyaltyPointsRequested)||loyaltyPointsRequested<500||loyaltyPointsRequested%100!==0){
          return json({error:"Use at least 500 points in steps of 100"},400,origin);
        }
        await ensureLoyaltyTables(env);
        const balance=await env.DB.prepare(`
          SELECT COALESCE((SELECT SUM(points) FROM loyalty_transactions WHERE user_id=?),0)
            - COALESCE((SELECT SUM(points) FROM loyalty_redemptions WHERE user_id=?),0)
            + COALESCE((SELECT SUM(points_delta) FROM loyalty_adjustments WHERE user_id=?),0) AS points
        `).bind(user.id,user.id,user.id).first();
        if(loyaltyPointsRequested>Number(balance?.points||0)){
          return json({error:"Not enough loyalty points"},400,origin);
        }
        loyaltyDiscount=loyaltyPointsRequested/10;
      }

      // Validate and calculate any coupon on the server; never trust browser totals.
      const couponCode = String(data.coupon_code || "").trim().toUpperCase();
      let discountAmount = 0;
      if (couponCode) {
        const coupon = await env.DB.prepare(`
          SELECT code,discount_percent FROM coupons
          WHERE UPPER(code)=? AND active=1
            AND (expires_at IS NULL OR expires_at='' OR expires_at>?)
        `).bind(couponCode, now()).first();
        if (!coupon) return json({ error: "Invalid or expired coupon" }, 400, origin);
        discountAmount = Math.round(subtotal * Number(coupon.discount_percent) / 100 * 100) / 100;
      }
      const deliveryFee = 0;
      if(loyaltyDiscount>Math.max(0,subtotal-discountAmount)){
        return json({error:"Loyalty discount cannot exceed the remaining order amount"},400,origin);
      }
      const total = Math.max(0, subtotal - discountAmount - loyaltyDiscount) + deliveryFee;
      const orderColumnsResult = await env.DB.prepare("PRAGMA table_info(orders)").all();
      const orderColumnNames = new Set((orderColumnsResult.results || []).map(column => column.name));
      const supportsCouponFields = orderColumnNames.has("coupon_code") && orderColumnNames.has("discount_amount");
      const supportsLoyaltyFields = orderColumnNames.has("loyalty_points_used") && orderColumnNames.has("loyalty_discount");
      if (loyaltyPointsRequested && !supportsLoyaltyFields) {
        return json({error:"Loyalty checkout setup is not ready. Please retry shortly."},503,origin);
      }
      if (couponCode && !supportsCouponFields) {
        return json({ error: "Coupon checkout needs a one-time database update. Please contact the store administrator." }, 503, origin);
      }

      const orderId = randomId();
      const orderCode =
        "NR-" + Date.now().toString().slice(-9);

      const statements = [];

      // Only the total product stock is decremented, regardless of size/color.
      for (const entry of stockTotals.values()) {
        statements.push(env.DB.prepare(`
          UPDATE products SET stock=stock-?,updated_at=?
          WHERE id=? AND status='published' AND active=1 AND stock>=?
        `).bind(entry.quantity, now(), entry.product.id, entry.quantity));
      }

      if (supportsCouponFields) {
        statements.push(env.DB.prepare(`
          INSERT INTO orders
          (id,user_id,order_code,customer_name,phone,address,district,
           payment_method,subtotal,discount_amount,coupon_code,delivery_fee,total,status,created_at,
           loyalty_points_used,loyalty_discount)
          VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
        `).bind(orderId,user.id,orderCode,customerName,phone,address,district,
          payment,subtotal,discountAmount,couponCode||null,deliveryFee,total,"new",now(),
          loyaltyPointsRequested,loyaltyDiscount));
      } else {
        statements.push(env.DB.prepare(`
          INSERT INTO orders
          (id,user_id,order_code,customer_name,phone,address,district,
           payment_method,subtotal,delivery_fee,total,status,created_at,
           loyalty_points_used,loyalty_discount)
          VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
        `).bind(orderId,user.id,orderCode,customerName,phone,address,district,
          payment,subtotal,deliveryFee,total,"new",now(),loyaltyPointsRequested,loyaltyDiscount));
      }

      for (const item of cleanItems) {
        statements.push(
          env.DB.prepare(`
            INSERT INTO order_items
            (id,order_id,product_id,product_name,unit_price,quantity,
             selected_size,selected_color,variant_id,sku)
            VALUES(?,?,?,?,?,?,?,?,?,?)
          `).bind(
            randomId(),
            orderId,
            item.product.id,
            item.product.name_en,
            item.unitPrice,
            item.quantity,
            item.size,
            item.color,
            null,
            item.product.sku || null
          )
        );
      }

      if(loyaltyPointsRequested>0){
        statements.push(env.DB.prepare(`
          INSERT INTO loyalty_redemptions(id,user_id,order_id,points,discount_amount,created_at)
          VALUES(?,?,?,?,?,?)
        `).bind(randomId(),user.id,orderId,loyaltyPointsRequested,loyaltyDiscount,now()));
      }

      const batchResults = await env.DB.batch(statements);

      // A guarded stock UPDATE can succeed as SQL while changing zero rows.
      // Check every stock result before treating the order as placed.
      const stockEntries = [...stockTotals.values()];
      const failedStockIndexes = stockEntries
        .map((entry, index) => ({
          entry,
          index,
          changes: Number(batchResults[index]?.meta?.changes || 0)
        }))
        .filter(result => result.changes !== 1);

      if (failedStockIndexes.length) {
        // Remove the unfulfillable order and restore only stock rows
        // that this batch actually decremented.
        const compensation = [];

        for (let index = 0; index < stockEntries.length; index++) {
          if (Number(batchResults[index]?.meta?.changes || 0) !== 1) continue;
          const entry = stockEntries[index];
          compensation.push(
            env.DB.prepare(`
              UPDATE products
              SET stock=stock+?, updated_at=?
              WHERE id=?
            `).bind(entry.quantity, now(), entry.product.id)
          );
        }

        compensation.push(
          env.DB.prepare("DELETE FROM order_items WHERE order_id=?").bind(orderId),
          env.DB.prepare("DELETE FROM orders WHERE id=?").bind(orderId)
        );

        try {
          await env.DB.batch(compensation);
        } catch (compensationError) {
          console.error("Order stock compensation failed:", compensationError);
          return json({
            error: "Stock changed during checkout. Please contact the store administrator before retrying."
          }, 500, origin);
        }

        return json({
          error: "Some products are no longer available in the requested quantity. Please refresh your cart and try again."
        }, 409, origin);
      }

      // History/notification failures must not make a placed order
      // appear to have failed.
      try {
        await addHistory(
          env,
          orderId,
          "",
          "new",
          user.id,
          "customer",
          "Order placed"
        );

        await notifyAdmin(
          env,
          "new_order",
          "New Order Received",
          `Order ${orderCode} received. Total: ${total}`,
          orderId
        );
      } catch (notificationError) {
        console.error(
          "Order created but history/notification failed:",
          notificationError
        );
      }

      return json({
        ok: true,
        order_id: orderId,
        order_code: orderCode,
        subtotal,
        discount_amount: discountAmount,
        coupon_code: couponCode || null,
        delivery_fee: deliveryFee,
        total
      }, 201, origin);
    }
        // CUSTOMER NOTIFICATIONS — derived from the signed-in customer's own order history
    if (path === "/api/my-notifications" && method === "GET") {
      const user = await requireUser(request, env);
      if (!user) return json({ error: "Unauthorized" }, 401, origin);
      await env.DB.prepare(`CREATE TABLE IF NOT EXISTS customer_notification_reads (
        user_id TEXT NOT NULL, history_id TEXT NOT NULL, read_at TEXT NOT NULL,
        PRIMARY KEY(user_id,history_id)
      )`).run();
      const result = await env.DB.prepare(`
        SELECT h.id,h.order_id,h.old_status,h.new_status,h.note,h.created_at,o.order_code,
               CASE WHEN r.history_id IS NULL THEN 0 ELSE 1 END AS is_read
        FROM order_status_history h JOIN orders o ON o.id=h.order_id
        LEFT JOIN customer_notification_reads r ON r.history_id=h.id AND r.user_id=?
        WHERE o.user_id=? ORDER BY h.created_at DESC LIMIT 100
      `).bind(user.id,user.id).all();
      const notifications=result.results||[];
      await env.DB.prepare(`CREATE TABLE IF NOT EXISTS support_requests (
        id TEXT PRIMARY KEY,user_id TEXT NOT NULL,order_id TEXT,category TEXT NOT NULL,
        subject TEXT NOT NULL,message TEXT NOT NULL,status TEXT NOT NULL DEFAULT 'open',
        ticket_code TEXT NOT NULL,created_at TEXT NOT NULL,updated_at TEXT NOT NULL
      )`).run();
      await env.DB.prepare(`CREATE TABLE IF NOT EXISTS support_replies (
        id TEXT PRIMARY KEY,support_request_id TEXT NOT NULL,admin_id TEXT NOT NULL,
        message TEXT NOT NULL,created_at TEXT NOT NULL
      )`).run();
      await env.DB.prepare(`CREATE TABLE IF NOT EXISTS customer_support_reply_reads (
        user_id TEXT NOT NULL,reply_id TEXT NOT NULL,read_at TEXT NOT NULL,
        PRIMARY KEY(user_id,reply_id)
      )`).run();
      const supportResult=await env.DB.prepare(`
        SELECT sr.id AS reply_id,s.id AS support_request_id,s.ticket_code,s.subject,sr.message,sr.created_at,
          CASE WHEN rr.reply_id IS NULL THEN 0 ELSE 1 END AS is_read
        FROM support_replies sr
        JOIN support_requests s ON s.id=sr.support_request_id
        LEFT JOIN customer_support_reply_reads rr ON rr.reply_id=sr.id AND rr.user_id=?
        WHERE s.user_id=? ORDER BY sr.created_at DESC LIMIT 100
      `).bind(user.id,user.id).all();
      const support_notifications=supportResult.results||[];
      const support_unread_count=support_notifications.filter(item=>!item.is_read).length;
      return json({notifications,unread_count:notifications.filter(item=>!item.is_read).length+support_unread_count,support_notifications,support_unread_count},200,origin);
    }

    if (path === "/api/my-notifications/read-all" && method === "PATCH") {
      const user = await requireUser(request, env);
      if (!user) return json({error:"Unauthorized"},401,origin);
      await env.DB.prepare(`CREATE TABLE IF NOT EXISTS customer_notification_reads (
        user_id TEXT NOT NULL, history_id TEXT NOT NULL, read_at TEXT NOT NULL,
        PRIMARY KEY(user_id,history_id)
      )`).run();
      await env.DB.prepare(`
        INSERT OR IGNORE INTO customer_notification_reads(user_id,history_id,read_at)
        SELECT ?,h.id,? FROM order_status_history h JOIN orders o ON o.id=h.order_id WHERE o.user_id=?
      `).bind(user.id,now(),user.id).run();
      await env.DB.prepare(`CREATE TABLE IF NOT EXISTS support_requests (
        id TEXT PRIMARY KEY,user_id TEXT NOT NULL,order_id TEXT,category TEXT NOT NULL,
        subject TEXT NOT NULL,message TEXT NOT NULL,status TEXT NOT NULL DEFAULT 'open',
        ticket_code TEXT NOT NULL,created_at TEXT NOT NULL,updated_at TEXT NOT NULL
      )`).run();
      await env.DB.prepare(`CREATE TABLE IF NOT EXISTS support_replies (
        id TEXT PRIMARY KEY,support_request_id TEXT NOT NULL,admin_id TEXT NOT NULL,
        message TEXT NOT NULL,created_at TEXT NOT NULL
      )`).run();
      await env.DB.prepare(`CREATE TABLE IF NOT EXISTS customer_support_reply_reads (
        user_id TEXT NOT NULL,reply_id TEXT NOT NULL,read_at TEXT NOT NULL,
        PRIMARY KEY(user_id,reply_id)
      )`).run();
      await env.DB.prepare(`
        INSERT OR IGNORE INTO customer_support_reply_reads(user_id,reply_id,read_at)
        SELECT ?,sr.id,? FROM support_replies sr JOIN support_requests s ON s.id=sr.support_request_id WHERE s.user_id=?
      `).bind(user.id,now(),user.id).run();
      return json({ok:true},200,origin);
    }

    const customerNotificationReadMatch=path.match(/^\/api\/my-notifications\/([^/]+)\/read$/);
    if (customerNotificationReadMatch && method === "PATCH") {
      const user=await requireUser(request,env);
      if(!user)return json({error:"Unauthorized"},401,origin);
      await env.DB.prepare(`CREATE TABLE IF NOT EXISTS customer_notification_reads (
        user_id TEXT NOT NULL, history_id TEXT NOT NULL, read_at TEXT NOT NULL,
        PRIMARY KEY(user_id,history_id)
      )`).run();
      const history=await env.DB.prepare(`
        SELECT h.id FROM order_status_history h JOIN orders o ON o.id=h.order_id
        WHERE h.id=? AND o.user_id=?
      `).bind(customerNotificationReadMatch[1],user.id).first();
      if(!history)return json({error:"Notification not found"},404,origin);
      await env.DB.prepare(`
        INSERT OR IGNORE INTO customer_notification_reads(user_id,history_id,read_at) VALUES(?,?,?)
      `).bind(user.id,history.id,now()).run();
      return json({ok:true},200,origin);
    }

    const supportReplyReadMatch=path.match(/^\/api\/my-support-replies\/([^/]+)\/read$/);
    if(supportReplyReadMatch&&method==="PATCH"){
      const user=await requireUser(request,env);
      if(!user)return json({error:"Unauthorized"},401,origin);
      await env.DB.prepare(`CREATE TABLE IF NOT EXISTS customer_support_reply_reads (
        user_id TEXT NOT NULL,reply_id TEXT NOT NULL,read_at TEXT NOT NULL,
        PRIMARY KEY(user_id,reply_id)
      )`).run();
      const reply=await env.DB.prepare(`
        SELECT sr.id FROM support_replies sr
        JOIN support_requests s ON s.id=sr.support_request_id
        WHERE sr.id=? AND s.user_id=?
      `).bind(supportReplyReadMatch[1],user.id).first();
      if(!reply)return json({error:"Support reply not found"},404,origin);
      await env.DB.prepare("INSERT OR IGNORE INTO customer_support_reply_reads(user_id,reply_id,read_at) VALUES(?,?,?)").bind(user.id,reply.id,now()).run();
      return json({ok:true},200,origin);
    }

    // CUSTOMER SUPPORT REQUESTS
    if (path === "/api/support-requests" && method === "GET") {
      const user=await requireUser(request,env);
      if(!user)return json({error:"Unauthorized"},401,origin);
      await env.DB.prepare(`CREATE TABLE IF NOT EXISTS support_requests (
        id TEXT PRIMARY KEY,user_id TEXT NOT NULL,order_id TEXT,category TEXT NOT NULL,
        subject TEXT NOT NULL,message TEXT NOT NULL,status TEXT NOT NULL DEFAULT 'open',
        ticket_code TEXT NOT NULL,created_at TEXT NOT NULL,updated_at TEXT NOT NULL
      )`).run();
      await env.DB.prepare(`CREATE TABLE IF NOT EXISTS support_replies (
        id TEXT PRIMARY KEY,support_request_id TEXT NOT NULL,admin_id TEXT NOT NULL,
        message TEXT NOT NULL,created_at TEXT NOT NULL
      )`).run();
      await env.DB.prepare(`CREATE TABLE IF NOT EXISTS support_customer_replies (
        id TEXT PRIMARY KEY,support_request_id TEXT NOT NULL,user_id TEXT NOT NULL,message TEXT NOT NULL,created_at TEXT NOT NULL
      )`).run();
      const result=await env.DB.prepare(`
        SELECT s.id,s.ticket_code,s.category,s.subject,s.status,s.created_at,o.order_code,
          (SELECT sr.message FROM support_replies sr WHERE sr.support_request_id=s.id ORDER BY sr.created_at DESC LIMIT 1) AS admin_reply,
          (SELECT sr.created_at FROM support_replies sr WHERE sr.support_request_id=s.id ORDER BY sr.created_at DESC LIMIT 1) AS replied_at,
          (SELECT cr.message FROM support_customer_replies cr WHERE cr.support_request_id=s.id ORDER BY cr.created_at DESC LIMIT 1) AS customer_reply,
          (SELECT cr.created_at FROM support_customer_replies cr WHERE cr.support_request_id=s.id ORDER BY cr.created_at DESC LIMIT 1) AS customer_replied_at
        FROM support_requests s LEFT JOIN orders o ON o.id=s.order_id
        WHERE s.user_id=? ORDER BY s.created_at DESC LIMIT 100
      `).bind(user.id).all();
      return json({requests:result.results||[]},200,origin);
    }
    if (path === "/api/support-requests" && method === "POST") {
      const user=await requireUser(request,env);
      if(!user)return json({error:"Unauthorized"},401,origin);
      const data=await body(request),category=String(data.category||"").trim(),subject=String(data.subject||"").trim(),message=String(data.message||"").trim();
      const allowed=["Order status","Delivery","Payment","Return or exchange","Product information","Account or login","Other"];
      if(!allowed.includes(category)||!subject||!message)return json({error:"Please provide a valid topic, subject and message"},400,origin);
      if(subject.length>120||message.length>3000)return json({error:"Subject or message is too long"},400,origin);
      let orderId=data.order_id?String(data.order_id):null,orderCode="";
      if(orderId){const order=await env.DB.prepare("SELECT id,order_code FROM orders WHERE id=? AND user_id=?").bind(orderId,user.id).first();if(!order)return json({error:"Selected order was not found"},404,origin);orderId=order.id;orderCode=order.order_code||"";}
      await env.DB.prepare(`CREATE TABLE IF NOT EXISTS support_requests (
        id TEXT PRIMARY KEY,user_id TEXT NOT NULL,order_id TEXT,category TEXT NOT NULL,
        subject TEXT NOT NULL,message TEXT NOT NULL,status TEXT NOT NULL DEFAULT 'open',
        ticket_code TEXT NOT NULL,created_at TEXT NOT NULL,updated_at TEXT NOT NULL
      )`).run();
      const id=randomId(),ticketCode="NRH-"+Date.now().toString().slice(-8),createdAt=now();
      await env.DB.prepare(`INSERT INTO support_requests(id,user_id,order_id,category,subject,message,status,ticket_code,created_at,updated_at) VALUES(?,?,?,?,?,?,'open',?,?,?)`).bind(id,user.id,orderId,category,subject,message,ticketCode,createdAt,createdAt).run();
      try{await notifyAdmin(env,"support_request","New Customer Support Request",ticketCode+" · "+category+" · "+subject+" · "+user.name+" ("+user.email+")"+(orderCode?" · Order "+orderCode:""),id);}catch(error){console.error("Support notification failed:",error);}
      return json({ok:true,ticket_code:ticketCode,message:"Support request submitted"},201,origin);
    }
    if (path === "/api/admin/support-requests" && method === "GET") {
      const admin=await requireAdmin(request,env);
      if(!admin)return json({error:"Admin access required"},403,origin);
      await env.DB.prepare(`CREATE TABLE IF NOT EXISTS support_requests (
        id TEXT PRIMARY KEY,user_id TEXT NOT NULL,order_id TEXT,category TEXT NOT NULL,
        subject TEXT NOT NULL,message TEXT NOT NULL,status TEXT NOT NULL DEFAULT 'open',
        ticket_code TEXT NOT NULL,created_at TEXT NOT NULL,updated_at TEXT NOT NULL
      )`).run();
      await env.DB.prepare(`CREATE TABLE IF NOT EXISTS support_replies (
        id TEXT PRIMARY KEY,support_request_id TEXT NOT NULL,admin_id TEXT NOT NULL,
        message TEXT NOT NULL,created_at TEXT NOT NULL
      )`).run();
      await env.DB.prepare(`CREATE TABLE IF NOT EXISTS support_customer_replies (
        id TEXT PRIMARY KEY,support_request_id TEXT NOT NULL,user_id TEXT NOT NULL,message TEXT NOT NULL,created_at TEXT NOT NULL
      )`).run();
      await env.DB.prepare(`CREATE TABLE IF NOT EXISTS admin_support_request_reads (
        admin_id TEXT NOT NULL,support_request_id TEXT NOT NULL,read_at TEXT NOT NULL,
        PRIMARY KEY(admin_id,support_request_id)
      )`).run();
      await env.DB.prepare(`CREATE TABLE IF NOT EXISTS admin_support_customer_reply_reads (
        admin_id TEXT NOT NULL,reply_id TEXT NOT NULL,read_at TEXT NOT NULL,
        PRIMARY KEY(admin_id,reply_id)
      )`).run();
      const result=await env.DB.prepare(`SELECT s.*,u.name AS customer_name,u.email AS customer_email,u.phone AS customer_phone,o.order_code,
        (SELECT sr.message FROM support_replies sr WHERE sr.support_request_id=s.id ORDER BY sr.created_at DESC LIMIT 1) AS admin_reply,
        (SELECT sr.created_at FROM support_replies sr WHERE sr.support_request_id=s.id ORDER BY sr.created_at DESC LIMIT 1) AS replied_at,
        CASE WHEN ar.support_request_id IS NULL THEN 1 ELSE 0 END AS is_unread,
        (SELECT COUNT(*) FROM support_customer_replies cr
          LEFT JOIN admin_support_customer_reply_reads crr ON crr.reply_id=cr.id AND crr.admin_id=?
          WHERE cr.support_request_id=s.id AND crr.reply_id IS NULL) AS unread_customer_replies,
        (SELECT cr.message FROM support_customer_replies cr WHERE cr.support_request_id=s.id ORDER BY cr.created_at DESC LIMIT 1) AS latest_customer_reply
        FROM support_requests s JOIN users u ON u.id=s.user_id LEFT JOIN orders o ON o.id=s.order_id
        LEFT JOIN admin_support_request_reads ar ON ar.support_request_id=s.id AND ar.admin_id=?
        ORDER BY s.created_at DESC LIMIT 200`).bind(admin.id,admin.id).all();
      const requests=result.results||[];
      const unreadRequests=requests.filter(x=>x.is_unread).length;
      const unreadCustomerReplies=requests.reduce((sum,x)=>sum+Number(x.unread_customer_replies||0),0);
      return json({requests,unread_requests:unreadRequests,unread_customer_replies:unreadCustomerReplies,unread_activity:unreadRequests+unreadCustomerReplies},200,origin);
    }
    const customerSupportReplyMatch=path.match(/^\/api\/support-requests\/([^/]+)\/replies$/);
    if(customerSupportReplyMatch&&method==="POST"){
      const user=await requireUser(request,env);
      if(!user)return json({error:"Unauthorized"},401,origin);
      const data=await body(request),message=String(data.message||"").trim();
      if(!message)return json({error:"Please write a message"},400,origin);
      if(message.length>3000)return json({error:"Message must be 3000 characters or fewer"},400,origin);
      const ticket=await env.DB.prepare("SELECT id,ticket_code FROM support_requests WHERE id=? AND user_id=?").bind(customerSupportReplyMatch[1],user.id).first();
      if(!ticket)return json({error:"Support request not found"},404,origin);
      await env.DB.prepare(`CREATE TABLE IF NOT EXISTS support_customer_replies (
        id TEXT PRIMARY KEY,support_request_id TEXT NOT NULL,user_id TEXT NOT NULL,message TEXT NOT NULL,created_at TEXT NOT NULL
      )`).run();
      const createdAt=now();
      await env.DB.prepare("INSERT INTO support_customer_replies(id,support_request_id,user_id,message,created_at) VALUES(?,?,?,?,?)").bind(randomId(),ticket.id,user.id,message,createdAt).run();
      await env.DB.prepare("UPDATE support_requests SET updated_at=? WHERE id=?").bind(createdAt,ticket.id).run();
      try {
        await notifyAdmin(
          env,
          "support_reply",
          "New Customer Support Message",
          ticket.ticket_code + " · " + user.name + " (" + user.email + "): " + message.slice(0, 220),
          ticket.id
        );
      } catch (notificationError) {
        console.error("Customer support reply notification failed:", notificationError);
      }
      return json({ok:true,ticket_code:ticket.ticket_code,created_at:createdAt},201,origin);
    }

    // ADMIN SUPPORT REPLIES
    const supportReplyMatch=path.match(/^\/api\/admin\/support-requests\/([^/]+)\/replies$/);
    if(supportReplyMatch&&method==="GET"){
      const admin=await requireAdmin(request,env);
      if(!admin)return json({error:"Admin access required"},403,origin);
      const ticket=await env.DB.prepare("SELECT id FROM support_requests WHERE id=?").bind(supportReplyMatch[1]).first();
      if(!ticket)return json({error:"Support request not found"},404,origin);
      await env.DB.prepare(`CREATE TABLE IF NOT EXISTS support_replies (
        id TEXT PRIMARY KEY,support_request_id TEXT NOT NULL,admin_id TEXT NOT NULL,
        message TEXT NOT NULL,created_at TEXT NOT NULL
      )`).run();
      await env.DB.prepare(`CREATE TABLE IF NOT EXISTS support_customer_replies (
        id TEXT PRIMARY KEY,support_request_id TEXT NOT NULL,user_id TEXT NOT NULL,message TEXT NOT NULL,created_at TEXT NOT NULL
      )`).run();
      const result=await env.DB.prepare(`
        SELECT id,message,created_at,'admin' AS sender FROM support_replies WHERE support_request_id=?
        UNION ALL
        SELECT id,message,created_at,'customer' AS sender FROM support_customer_replies WHERE support_request_id=?
        ORDER BY created_at
      `).bind(ticket.id,ticket.id).all();
      return json({replies:result.results||[]},200,origin);
    }
    if(supportReplyMatch&&method==="POST"){
      const admin=await requireAdmin(request,env);
      if(!admin)return json({error:"Admin access required"},403,origin);
      const data=await body(request),message=String(data.message||"").trim();
      if(!message)return json({error:"Please write a reply"},400,origin);
      if(message.length>3000)return json({error:"Reply must be 3000 characters or fewer"},400,origin);
      const ticket=await env.DB.prepare("SELECT id,ticket_code FROM support_requests WHERE id=?").bind(supportReplyMatch[1]).first();
      if(!ticket)return json({error:"Support request not found"},404,origin);
      await env.DB.prepare(`CREATE TABLE IF NOT EXISTS support_replies (
        id TEXT PRIMARY KEY,support_request_id TEXT NOT NULL,admin_id TEXT NOT NULL,
        message TEXT NOT NULL,created_at TEXT NOT NULL
      )`).run();
      const createdAt=now();
      await env.DB.prepare("INSERT INTO support_replies(id,support_request_id,admin_id,message,created_at) VALUES(?,?,?,?,?)").bind(randomId(),ticket.id,admin.id,message,createdAt).run();
      await env.DB.prepare("UPDATE support_requests SET updated_at=? WHERE id=?").bind(createdAt,ticket.id).run();
      return json({ok:true,replied_at:createdAt},201,origin);
    }

    const adminSupportReadMatch=path.match(/^\/api\/admin\/support-requests\/([^/]+)\/read$/);
    if(adminSupportReadMatch&&method==="PATCH"){
      const admin=await requireAdmin(request,env);
      if(!admin)return json({error:"Admin access required"},403,origin);
      const ticket=await env.DB.prepare("SELECT id FROM support_requests WHERE id=?").bind(adminSupportReadMatch[1]).first();
      if(!ticket)return json({error:"Support request not found"},404,origin);
      await env.DB.prepare(`CREATE TABLE IF NOT EXISTS support_customer_replies (
        id TEXT PRIMARY KEY,support_request_id TEXT NOT NULL,user_id TEXT NOT NULL,message TEXT NOT NULL,created_at TEXT NOT NULL
      )`).run();
      await env.DB.prepare(`CREATE TABLE IF NOT EXISTS admin_support_request_reads (
        admin_id TEXT NOT NULL,support_request_id TEXT NOT NULL,read_at TEXT NOT NULL,
        PRIMARY KEY(admin_id,support_request_id)
      )`).run();
      await env.DB.prepare(`CREATE TABLE IF NOT EXISTS admin_support_customer_reply_reads (
        admin_id TEXT NOT NULL,reply_id TEXT NOT NULL,read_at TEXT NOT NULL,
        PRIMARY KEY(admin_id,reply_id)
      )`).run();
      const readAt=now();
      await env.DB.prepare("INSERT OR REPLACE INTO admin_support_request_reads(admin_id,support_request_id,read_at) VALUES(?,?,?)").bind(admin.id,ticket.id,readAt).run();
      await env.DB.prepare(`
        INSERT OR IGNORE INTO admin_support_customer_reply_reads(admin_id,reply_id,read_at)
        SELECT ?,id,? FROM support_customer_replies WHERE support_request_id=?
      `).bind(admin.id,readAt,ticket.id).run();
      return json({ok:true},200,origin);
    }

    const supportStatusMatch=path.match(new RegExp("^/api/admin/support-requests/([^/]+)$"));
    if(supportStatusMatch&&method==="PATCH"){
      const admin=await requireAdmin(request,env);
      if(!admin)return json({error:"Admin access required"},403,origin);
      const data=await body(request),status=String(data.status||"");
      if(!["open","in_review","resolved"].includes(status))return json({error:"Invalid support status"},400,origin);
      const result=await env.DB.prepare("UPDATE support_requests SET status=?,updated_at=? WHERE id=?").bind(status,now(),supportStatusMatch[1]).run();
      if(!result.meta.changes)return json({error:"Support request not found"},404,origin);
      return json({ok:true},200,origin);
    }

    // CUSTOMER ORDER HISTORY
    if (path === "/api/my-orders" && method === "GET") {
      const user = await requireUser(request, env);

      if (!user) {
        return json({ error: "Unauthorized" }, 401, origin);
      }

      await ensureOrderReviewsTable(env);
      const result = await env.DB.prepare(`
        SELECT o.*
        FROM orders o
        LEFT JOIN order_archives oa ON oa.order_id=o.id
        WHERE o.user_id=? AND oa.order_id IS NULL
        ORDER BY o.created_at DESC
      `).bind(user.id).all();

      const orders = [];

      for (const order of result.results || []) {
        const [items, history, cancellations, review] = await Promise.all([
          env.DB.prepare(`
            SELECT oi.*,p.image_url
            FROM order_items oi
            LEFT JOIN products p ON p.id=oi.product_id
            WHERE oi.order_id=?
          `).bind(order.id).all(),

          env.DB.prepare(`
            SELECT *
            FROM order_status_history
            WHERE order_id=?
            ORDER BY created_at
          `).bind(order.id).all(),

          env.DB.prepare(`
            SELECT *
            FROM cancellation_requests
            WHERE order_id=?
            ORDER BY created_at DESC
          `).bind(order.id).all(),

          env.DB.prepare(`
            SELECT id,rating,feedback,created_at FROM order_reviews
            WHERE order_id=? AND user_id=?
          `).bind(order.id,user.id).first()
        ]);

        orders.push({
          ...order,
          items: items.results || [],
          history: history.results || [],
          cancellation_requests: cancellations.results || [],
          review: review || null
        });
      }

      return json({ orders }, 200, origin);
    }

    // CUSTOMER ORDER RATING & FEEDBACK
    const orderReviewMatch = path.match(/^\/api\/my-orders\/([^/]+)\/review$/);
    if (orderReviewMatch && method === "POST") {
      const user = await requireUser(request, env);
      if (!user) return json({ error: "Unauthorized" }, 401, origin);
      await ensureOrderReviewsTable(env);
      const orderId = orderReviewMatch[1], data = await body(request);
      const rating = Number(data.rating), feedback = String(data.feedback || "").trim();
      if (!Number.isInteger(rating) || rating < 1 || rating > 5)
        return json({ error: "Please select a rating from 1 to 5" }, 400, origin);
      if (feedback.length > 2000)
        return json({ error: "Feedback must be 2000 characters or less" }, 400, origin);
      const order = await env.DB.prepare("SELECT id,status FROM orders WHERE id=? AND user_id=?").bind(orderId,user.id).first();
      if (!order) return json({ error: "Order not found" }, 404, origin);
      if (String(order.status).toLowerCase() !== "delivered")
        return json({ error: "You can review an order only after it is delivered" }, 409, origin);
      try {
        const reviewId=randomId(), createdAt=now();
        await env.DB.prepare(`INSERT INTO order_reviews (id,order_id,user_id,rating,feedback,created_at) VALUES(?,?,?,?,?,?)`).bind(reviewId,orderId,user.id,rating,feedback,createdAt).run();
        try { await notifyAdmin(env,"order_review","New Order Feedback",`A customer rated order ${orderId}: ${rating}/5 stars.`,orderId); }
        catch(e) { console.error("Review notification failed:",e); }
        return json({ok:true,review:{id:reviewId,rating,feedback,created_at:createdAt}},201,origin);
      } catch(error) {
        if(String(error.message||"").toLowerCase().includes("unique"))
          return json({error:"You have already reviewed this order"},409,origin);
        throw error;
      }
    }

    // ADMIN ORDER RATINGS & FEEDBACK
    if (path === "/api/admin/order-reviews" && method === "GET") {
      const admin = await requireAdmin(request, env);
      if (!admin) return json({error:"Admin access required"},403,origin);
      await ensureOrderReviewsTable(env);
      const result=await env.DB.prepare(`
        SELECT r.id,r.order_id,r.user_id,r.rating,r.feedback,r.created_at,
          o.order_code,o.total,o.status,u.name AS customer_name,u.email AS customer_email
        FROM order_reviews r JOIN orders o ON o.id=r.order_id
        LEFT JOIN users u ON u.id=r.user_id ORDER BY r.created_at DESC LIMIT 500
      `).all();
      return json({reviews:result.results||[]},200,origin);
    }

    // CUSTOMER CANCEL REQUEST
    const cancelRequestMatch =
      path.match(/^\/api\/my-orders\/([^/]+)\/cancellation-request$/);

    if (cancelRequestMatch && method === "POST") {
      const user = await requireUser(request, env);

      if (!user) {
        return json({ error: "Unauthorized" }, 401, origin);
      }

      const orderId = cancelRequestMatch[1];
      const data = await body(request);

      const order = await env.DB.prepare(`
        SELECT *
        FROM orders
        WHERE id=? AND user_id=?
      `).bind(orderId, user.id).first();

      if (!order) {
        return json({ error: "Order not found" }, 404, origin);
      }

      if (["delivered", "cancelled"].includes(String(order.status).toLowerCase())) {
        return json({
          error: "Delivered or cancelled orders cannot receive cancellation requests. Please contact the Help Center for delivered orders."
        }, 400, origin);
      }

      const existing = await env.DB.prepare(`
        SELECT id
        FROM cancellation_requests
        WHERE order_id=? AND status='pending'
      `).bind(orderId).first();

      if (existing) {
        return json({
          error: "Cancellation request already pending"
        }, 409, origin);
      }

      const reason = String(data.reason || "").trim();
      const otherReason = String(data.other_reason || "").trim();

      if (!reason) {
        return json({
          error: "Cancellation reason required"
        }, 400, origin);
      }

      if (reason.toLowerCase() === "other" && !otherReason) {
        return json({
          error: "Please explain the cancellation reason when selecting Other."
        }, 400, origin);
      }

      const requestId = randomId();
      const createdAt = now();

      await env.DB.batch([
        env.DB.prepare(`
          INSERT INTO cancellation_requests
          (id,order_id,user_id,reason,other_reason,status,created_at)
          VALUES(?,?,?,?,?,?,?)
        `).bind(
          requestId,
          orderId,
          user.id,
          reason,
          otherReason,
          "pending",
          createdAt
        ),

        env.DB.prepare(`
          UPDATE orders
          SET cancellation_request_status='pending',
              cancellation_request_reason=?,
              cancellation_request_other=?,
              cancellation_requested_at=?
          WHERE id=? AND user_id=?
        `).bind(
          reason,
          otherReason,
          createdAt,
          orderId,
          user.id
        )
      ]);

      try {
        await notifyAdmin(
          env,
          "cancellation",
          "Cancellation Request",
          `Customer requested cancellation for ${order.order_code}`,
          orderId
        );
      } catch (error) {
        console.error("Cancellation notification failed:", error);
      }

      return json({
        ok: true,
        request_id: requestId
      }, 201, origin);
    }

    // STORE SETTINGS (additive table, created safely on first use)
    if (path === "/api/store-settings" && method === "GET") {
      await env.DB.prepare(`CREATE TABLE IF NOT EXISTS store_settings (
        id INTEGER PRIMARY KEY CHECK(id=1),
        store_name TEXT NOT NULL DEFAULT 'NOORAA',
        contact_email TEXT NOT NULL DEFAULT '',
        contact_phone TEXT NOT NULL DEFAULT '',
        currency TEXT NOT NULL DEFAULT 'BDT',
        updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      )`).run();
      await env.DB.prepare("INSERT OR IGNORE INTO store_settings (id,store_name) VALUES(1,'NOORAA')").run();
      await env.DB.prepare("UPDATE store_settings SET contact_email=? WHERE id=1 AND (contact_email IS NULL OR contact_email='')").bind("zpacchowdhury@gmail.com").run();
      const settings = await env.DB.prepare("SELECT store_name,contact_email,contact_phone,currency FROM store_settings WHERE id=1").first();
      return json({ settings }, 200, origin);
    }

    if (path === "/api/admin/settings" && method === "GET") {
      const admin = await requireAdmin(request, env);
      if (!admin) return json({ error: "Admin access required" }, 403, origin);
      await env.DB.prepare(`CREATE TABLE IF NOT EXISTS store_settings (
        id INTEGER PRIMARY KEY CHECK(id=1),
        store_name TEXT NOT NULL DEFAULT 'NOORAA',
        contact_email TEXT NOT NULL DEFAULT '',
        contact_phone TEXT NOT NULL DEFAULT '',
        currency TEXT NOT NULL DEFAULT 'BDT',
        updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      )`).run();
      await env.DB.prepare("INSERT OR IGNORE INTO store_settings (id,store_name) VALUES(1,'NOORAA')").run();
      await env.DB.prepare("UPDATE store_settings SET contact_email=? WHERE id=1 AND (contact_email IS NULL OR contact_email='')").bind("zpacchowdhury@gmail.com").run();
      const settings = await env.DB.prepare("SELECT store_name,contact_email,contact_phone,currency FROM store_settings WHERE id=1").first();
      return json({ settings }, 200, origin);
    }

    if (path === "/api/admin/settings" && method === "PATCH") {
      const admin = await requireAdmin(request, env);
      if (!admin) return json({ error: "Admin access required" }, 403, origin);
      const data = await body(request);
      const storeName = String(data.store_name || "").trim();
      const contactEmail = String(data.contact_email || "").trim();
      const contactPhone = String(data.contact_phone || "").trim();
      if (!storeName || storeName.length > 100) return json({ error: "Store name is required and must be under 100 characters" }, 400, origin);
      if (contactEmail && !/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(contactEmail)) return json({ error: "Enter a valid contact email" }, 400, origin);
      if (contactPhone.length > 40) return json({ error: "Contact phone is too long" }, 400, origin);
      await env.DB.prepare(`CREATE TABLE IF NOT EXISTS store_settings (
        id INTEGER PRIMARY KEY CHECK(id=1),
        store_name TEXT NOT NULL DEFAULT 'NOORAA',
        contact_email TEXT NOT NULL DEFAULT '',
        contact_phone TEXT NOT NULL DEFAULT '',
        currency TEXT NOT NULL DEFAULT 'BDT',
        updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      )`).run();
      await env.DB.prepare("INSERT OR IGNORE INTO store_settings (id,store_name) VALUES(1,'NOORAA')").run();
      await env.DB.prepare("UPDATE store_settings SET contact_email=? WHERE id=1 AND (contact_email IS NULL OR contact_email='')").bind("zpacchowdhury@gmail.com").run();
      await env.DB.prepare("UPDATE store_settings SET store_name=?,contact_email=?,contact_phone=?,updated_at=? WHERE id=1").bind(storeName,contactEmail,contactPhone,now()).run();
      return json({ ok: true }, 200, origin);
    }


    // CUSTOMER HELP REPORTS
    if (path === "/api/help-requests" && method === "POST") {
      const user = await requireUser(request, env);
      if (!user) return json({ error: "Unauthorized" }, 401, origin);
      const data = await body(request);
      const orderId = String(data.order_id || "").trim();
      const subject = String(data.subject || "Order support").trim().slice(0,120);
      const message = String(data.message || "").trim();
      if (!orderId || !message) return json({ error: "Order and report details are required" }, 400, origin);
      if (message.length > 3000) return json({ error: "Report is too long (maximum 3000 characters)" }, 400, origin);
      const order = await env.DB.prepare("SELECT id,order_code,status FROM orders WHERE id=? AND user_id=?").bind(orderId,user.id).first();
      if (!order) return json({ error: "Order not found" }, 404, origin);
      if (String(order.status).toLowerCase() !== "delivered") return json({ error: "Help reports are available after delivery" }, 400, origin);
      await env.DB.prepare("CREATE TABLE IF NOT EXISTS help_requests (id TEXT PRIMARY KEY, order_id TEXT NOT NULL, user_id TEXT NOT NULL, subject TEXT NOT NULL DEFAULT 'Order support', message TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'open', admin_note TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL, updated_at TEXT NOT NULL)").run();
      const id = randomId(), timestamp = now();
      await env.DB.prepare("INSERT INTO help_requests (id,order_id,user_id,subject,message,status,created_at,updated_at) VALUES(?,?,?,?,?,'open',?,?)").bind(id,order.id,user.id,subject,message,timestamp,timestamp).run();
      try { await notifyAdmin(env,"help_report","New Customer Help Report","Help report for order " + (order.order_code || order.id),id); } catch(error) { console.error("Help report notification failed:",error); }
      return json({ ok:true, id },201,origin);
    }

    // ADMIN HELP REPORT INBOX
    if (path === "/api/admin/help-requests" && (method === "GET" || method === "PATCH")) {
      const admin = await requireAdmin(request, env);
      if (!admin) return json({ error: "Admin access required" }, 403, origin);
      await env.DB.prepare("CREATE TABLE IF NOT EXISTS help_requests (id TEXT PRIMARY KEY, order_id TEXT NOT NULL, user_id TEXT NOT NULL, subject TEXT NOT NULL DEFAULT 'Order support', message TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'open', admin_note TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL, updated_at TEXT NOT NULL)").run();
      if (method === "GET") {
        const rows = await env.DB.prepare("SELECT h.*,o.order_code,o.status AS order_status,o.customer_name,o.phone,u.email AS customer_email FROM help_requests h LEFT JOIN orders o ON o.id=h.order_id LEFT JOIN users u ON u.id=h.user_id ORDER BY h.created_at DESC LIMIT 300").all();
        return json({ requests: rows.results || [] },200,origin);
      }
      const data = await body(request), id = String(data.id || "");
      const status = String(data.status || ""), note = String(data.admin_note || "").trim().slice(0,1000);
      if (!id || !["open","in_progress","resolved"].includes(status)) return json({ error:"Invalid report update" },400,origin);
      const result = await env.DB.prepare("UPDATE help_requests SET status=?,admin_note=?,updated_at=? WHERE id=?").bind(status,note,now(),id).run();
      if (!result.meta || !result.meta.changes) return json({ error:"Report not found" },404,origin);
      return json({ ok:true },200,origin);
    }

    // ADMIN SUMMARY
    if (path === "/api/admin/summary" && method === "GET") {
      const admin = await requireAdmin(request, env);

      if (!admin) {
        return json({
          error: "Admin access required"
        }, 403, origin);
      }

      const [
        products,
        customers,
        orders,
        revenue,
        newOrders,
        deliveredOrders,
        cancelledOrders,
        cancellations
      ] = await Promise.all([
        env.DB.prepare(`
          SELECT COUNT(*) AS total FROM products
        `).first(),

        env.DB.prepare(`
          SELECT COUNT(*) AS total
          FROM users WHERE role='customer'
        `).first(),

        env.DB.prepare(`
          SELECT COUNT(*) AS total FROM orders
        `).first(),

        env.DB.prepare(`
          SELECT COALESCE(SUM(total),0) AS total
          FROM orders
          WHERE status!='cancelled'
        `).first(),

        env.DB.prepare(`
          SELECT COUNT(*) AS total
          FROM orders WHERE status='new'
        `).first(),

        env.DB.prepare(`
          SELECT COUNT(*) AS total
          FROM orders WHERE LOWER(status)='delivered'
        `).first(),

        env.DB.prepare(`
          SELECT COUNT(*) AS total
          FROM orders WHERE LOWER(status)='cancelled'
        `).first(),

        env.DB.prepare(`
          SELECT COUNT(*) AS total
          FROM cancellation_requests
          WHERE status='pending'
        `).first()
      ]);

      return json({
        products: products.total,
        customers: customers.total,
        orders: orders.total,
        revenue: revenue.total,
        new_orders: newOrders.total,
        delivered_orders: deliveredOrders.total,
        cancelled_orders: cancelledOrders.total,
        pending_cancellations: cancellations.total
      }, 200, origin);
    }

    // ADMIN MONTHLY REPORT (LAST 12 MONTHS)
    if (path === "/api/admin/monthly-report" && method === "GET") {
      const admin = await requireAdmin(request, env);
      if (!admin) {
        return json({ error: "Admin access required" }, 403, origin);
      }

      const result = await env.DB.prepare(`
        WITH RECURSIVE months(month, n) AS (
          SELECT strftime('%Y-%m', date('now','start of month','-11 months')), 0
          UNION ALL
          SELECT strftime('%Y-%m', date(month || '-01','+1 month')), n + 1
          FROM months WHERE n < 11
        )
        SELECT
          months.month AS month,
          COUNT(orders.id) AS order_count,
          COALESCE(SUM(CASE WHEN LOWER(orders.status)!='cancelled' THEN orders.total ELSE 0 END),0) AS revenue,
          COALESCE(SUM(CASE WHEN LOWER(orders.status)='delivered' THEN 1 ELSE 0 END),0) AS delivered_count,
          COALESCE(SUM(CASE WHEN LOWER(orders.status)='cancelled' THEN 1 ELSE 0 END),0) AS cancelled_count
        FROM months
        LEFT JOIN orders ON strftime('%Y-%m', orders.created_at)=months.month
        GROUP BY months.month
        ORDER BY months.month ASC
      `).all();

      return json({ monthly_reports: result.results || [] }, 200, origin);
    }

    // ADMIN DASHBOARD PERFORMANCE OVERVIEW
    if (path === "/api/admin/performance" && method === "GET") {
      const admin = await requireAdmin(request, env);
      if (!admin) return json({ error: "Admin access required" }, 403, origin);

      const [periods, daily, monthly, topProducts, recentOrders] = await Promise.all([
        env.DB.prepare(`
          SELECT
            COALESCE(SUM(CASE WHEN date(created_at)=date('now') AND LOWER(status)!='cancelled' THEN total ELSE 0 END),0) AS today,
            COALESCE(SUM(CASE WHEN date(created_at)>=date('now','-6 days') AND LOWER(status)!='cancelled' THEN total ELSE 0 END),0) AS last_7_days,
            COALESCE(SUM(CASE WHEN strftime('%Y-%m',created_at)=strftime('%Y-%m','now') AND LOWER(status)!='cancelled' THEN total ELSE 0 END),0) AS this_month
          FROM orders
        `).first(),
        env.DB.prepare(`
          WITH RECURSIVE days(day,n) AS (
            SELECT date('now','-6 days'),0
            UNION ALL SELECT date(day,'+1 day'),n+1 FROM days WHERE n<6
          )
          SELECT days.day,
            COALESCE(SUM(CASE WHEN LOWER(orders.status)!='cancelled' THEN orders.total ELSE 0 END),0) AS revenue,
            COUNT(orders.id) AS order_count
          FROM days LEFT JOIN orders ON date(orders.created_at)=days.day
          GROUP BY days.day ORDER BY days.day
        `).all(),
        env.DB.prepare(`
          WITH RECURSIVE months(month,n) AS (
            SELECT strftime('%Y-%m',date('now','start of month','-5 months')),0
            UNION ALL SELECT strftime('%Y-%m',date(month||'-01','+1 month')),n+1 FROM months WHERE n<5
          )
          SELECT months.month,
            COALESCE(SUM(CASE WHEN LOWER(orders.status)!='cancelled' THEN orders.total ELSE 0 END),0) AS revenue,
            COUNT(orders.id) AS order_count
          FROM months LEFT JOIN orders ON strftime('%Y-%m',orders.created_at)=months.month
          GROUP BY months.month ORDER BY months.month
        `).all(),
        env.DB.prepare(`
          SELECT oi.product_name,
            COALESCE(SUM(oi.quantity),0) AS units_sold,
            COALESCE(SUM(oi.unit_price*oi.quantity),0) AS sales
          FROM order_items oi
          INNER JOIN orders o ON o.id=oi.order_id
          WHERE LOWER(o.status)!='cancelled'
          GROUP BY oi.product_id,oi.product_name
          ORDER BY units_sold DESC,sales DESC
          LIMIT 5
        `).all(),
        env.DB.prepare(`
          SELECT o.id,o.order_code,o.customer_name,o.total,o.status,o.created_at
          FROM orders o
          LEFT JOIN order_archives oa ON oa.order_id=o.id
          WHERE oa.order_id IS NULL
          ORDER BY o.created_at DESC LIMIT 5
        `).all()
      ]);

      return json({
        periods: periods || {today:0,last_7_days:0,this_month:0},
        daily_sales: daily.results || [],
        monthly_sales: monthly.results || [],
        top_products: topProducts.results || [],
        recent_orders: recentOrders.results || []
      }, 200, origin);
    }

    // ADMIN DASHBOARD ADVANCED SALES ANALYTICS
    if (path === "/api/admin/advanced-analytics" && method === "GET") {
      const admin = await requireAdmin(request, env);
      if (!admin) return json({ error: "Admin access required" }, 403, origin);

      const [monthComparison, categorySales, customerSummary, topCustomers] = await Promise.all([
        env.DB.prepare(`
          SELECT
            COALESCE(SUM(CASE WHEN strftime('%Y-%m',created_at)=strftime('%Y-%m','now') AND LOWER(status)!='cancelled' THEN total ELSE 0 END),0) AS current_revenue,
            COALESCE(SUM(CASE WHEN strftime('%Y-%m',created_at)=strftime('%Y-%m',date('now','start of month','-1 month')) AND LOWER(status)!='cancelled' THEN total ELSE 0 END),0) AS previous_revenue,
            SUM(CASE WHEN strftime('%Y-%m',created_at)=strftime('%Y-%m','now') AND LOWER(status)!='cancelled' THEN 1 ELSE 0 END) AS current_orders,
            SUM(CASE WHEN strftime('%Y-%m',created_at)=strftime('%Y-%m',date('now','start of month','-1 month')) AND LOWER(status)!='cancelled' THEN 1 ELSE 0 END) AS previous_orders
          FROM orders
        `).first(),
        env.DB.prepare(`
          SELECT COALESCE(c.name_en,'Uncategorized') AS category_name,
            COALESCE(SUM(oi.quantity),0) AS units_sold,
            COALESCE(SUM(oi.unit_price*oi.quantity),0) AS sales
          FROM order_items oi
          INNER JOIN orders o ON o.id=oi.order_id
          LEFT JOIN products p ON p.id=oi.product_id
          LEFT JOIN categories c ON c.id=p.category_id
          WHERE LOWER(o.status)!='cancelled'
          GROUP BY COALESCE(c.name_en,'Uncategorized')
          ORDER BY sales DESC,units_sold DESC
          LIMIT 5
        `).all(),
        env.DB.prepare(`
          SELECT
            (SELECT COUNT(*) FROM (
              SELECT o.user_id FROM orders o
              WHERE LOWER(o.status)!='cancelled'
              GROUP BY o.user_id HAVING COUNT(*)>1
            )) AS repeat_customers,
            (SELECT COUNT(DISTINCT o.user_id) FROM orders o
              WHERE LOWER(o.status)!='cancelled') AS purchasing_customers,
            (SELECT COUNT(*) FROM users u
              WHERE u.role='customer'
              AND strftime('%Y-%m',u.created_at)=strftime('%Y-%m','now')) AS new_customers_this_month
        `).first(),
        env.DB.prepare(`
          SELECT o.user_id,MAX(o.customer_name) AS customer_name,
            COUNT(o.id) AS order_count,COALESCE(SUM(o.total),0) AS total_spent
          FROM orders o
          WHERE LOWER(o.status)!='cancelled'
          GROUP BY o.user_id
          ORDER BY total_spent DESC
          LIMIT 5
        `).all()
      ]);

      const currentRevenue = Number(monthComparison?.current_revenue || 0);
      const previousRevenue = Number(monthComparison?.previous_revenue || 0);
      const growth = previousRevenue > 0
        ? ((currentRevenue - previousRevenue) / previousRevenue) * 100
        : null;
      const currentOrders = Number(monthComparison?.current_orders || 0);

      return json({
        month_comparison: {
          current_revenue: currentRevenue,
          previous_revenue: previousRevenue,
          current_orders: currentOrders,
          previous_orders: Number(monthComparison?.previous_orders || 0),
          growth_percent: growth,
          average_order_value: currentOrders ? currentRevenue / currentOrders : 0
        },
        top_categories: categorySales.results || [],
        customer_insights: customerSummary || {
          repeat_customers: 0,
          purchasing_customers: 0,
          new_customers_this_month: 0
        },
        top_customers: topCustomers.results || []
      }, 200, origin);
    }

    // ADMIN PRODUCTS LIST
    if (path === "/api/admin/products" && method === "GET") {
      const admin = await requireAdmin(request, env);

      if (!admin) {
        return json({
          error: "Admin access required"
        }, 403, origin);
      }

      const result = await env.DB.prepare(`
        SELECT p.*,c.name_en AS category_name_en,
               c.name_bn AS category_name_bn
        FROM products p
        LEFT JOIN categories c ON c.id=p.category_id
        ORDER BY p.created_at DESC
      `).all();

      const products = (result.results || []).map(row => ({
        ...productOutput(row),
        sku: row.sku || "",
        variants: [],
        variant_count: 0,
        variant_stock: 0
      }));

      return json({ products }, 200, origin);
    }

    // ADMIN CREATE PRODUCT
    if (path === "/api/admin/products" && method === "POST") {
      const admin = await requireAdmin(request, env);

      if (!admin) {
        return json({
          error: "Admin access required"
        }, 403, origin);
      }

      const data = await body(request);

      const name = String(data.name_en || "").trim();
      const price = Number(data.price);
      const sku = String(data.sku || "").trim().toUpperCase();

      if (
        !name ||
        !Number.isFinite(price) ||
        price < 0
      ) {
        return json({
          error: "Product name and valid price required"
        }, 400, origin);
      }

      if (sku) {
        const duplicate = await env.DB.prepare(`
          SELECT id FROM products WHERE sku=?
        `).bind(sku).first();

        if (duplicate) {
          return json({
            error: "Product SKU already exists"
          }, 409, origin);
        }
      }

      const status = ["draft","published","archived"].includes(data.status) ? data.status : "draft";
      const id = randomId();
      const totalStock = Math.max(0, Math.floor(Number(data.stock || 0)));
      const sizes = Array.isArray(data.sizes) ? data.sizes : [];
      const colors = Array.isArray(data.colors) ? data.colors : [];

      const images = Array.isArray(data.images)
        ? data.images
            .map(value => String(value || "").trim())
            .filter(Boolean)
        : [];

      const imageUrl = String(
        data.image_url || images[0] || ""
      ).trim();

      try {
        await env.DB.prepare(`
          INSERT INTO products
          (id,sku,category_id,name_en,name_bn,description_en,description_bn,
           price,compare_price,image_url,images_json,stock,active,
           sizes_json,colors_json,brand,gender,status,is_featured,created_at)
          VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
        `).bind(
          id,
          sku || null,
          data.category_id || null,
          name,
          String(data.name_bn || ""),
          String(data.description_en || ""),
          String(data.description_bn || ""),
          price,
          Math.max(0, Number(data.compare_price || 0)),
          imageUrl,
          JSON.stringify(images),
          totalStock,
          status === "published" ? 1 : 0,
          JSON.stringify(sizes),
          JSON.stringify(colors),
          String(data.brand || "NOORAA"),
          String(data.gender || "Unisex"),
          status,
          data.is_featured ? 1 : 0,
          now()
        ).run();

      } catch (error) {
        // Remove an incomplete product if variant saving failed.
        try {
          await env.DB.prepare(`
            DELETE FROM products WHERE id=?
          `).bind(id).run();
        } catch (cleanupError) {
          console.error("Product cleanup failed:", cleanupError);
        }

        throw error;
      }

      return json({
        ok: true,
        id,
        sku,
        stock: totalStock,
        variant_count: 0
      }, 201, origin);
    }

    // ADMIN UPDATE PRODUCT
    const adminProductMatch =
      path.match(/^\/api\/admin\/products\/([^/]+)$/);

    if (adminProductMatch && method === "PATCH") {
      const admin = await requireAdmin(request, env);

      if (!admin) {
        return json({
          error: "Admin access required"
        }, 403, origin);
      }

      const id = adminProductMatch[1];
      const data = await body(request);

      const existing = await env.DB.prepare(`
        SELECT * FROM products WHERE id=?
      `).bind(id).first();

      if (!existing) {
        return json({
          error: "Product not found"
        }, 404, origin);
      }

      const status = [
        "draft",
        "published",
        "archived"
      ].includes(data.status)
        ? data.status
        : existing.status;

      const sku = data.sku === undefined
        ? (existing.sku || "")
        : String(data.sku || "").trim().toUpperCase();

      if (sku) {
        const duplicate = await env.DB.prepare(`
          SELECT id FROM products
          WHERE sku=? AND id!=?
        `).bind(sku, id).first();

        if (duplicate) {
          return json({
            error: "Product SKU already exists"
          }, 409, origin);
        }
      }

      const totalStock = Math.max(0, Math.floor(Number(data.stock ?? existing.stock)));
      const sizes = data.sizes ?? parseJSON(existing.sizes_json);
      const colors = data.colors ?? parseJSON(existing.colors_json);

      const images = data.images === undefined
        ? parseJSON(existing.images_json)
        : (
            Array.isArray(data.images)
              ? data.images.map(value => String(value || "").trim()).filter(Boolean)
              : []
          );

      const imageUrl = data.image_url === undefined
        ? (existing.image_url || images[0] || "")
        : String(data.image_url || "").trim();

      try {
        await env.DB.prepare(`
          UPDATE products SET
            sku=?,
            category_id=?,
            name_en=?,
            name_bn=?,
            description_en=?,
            description_bn=?,
            price=?,
            compare_price=?,
            image_url=?,
            images_json=?,
            stock=?,
            active=?,
            sizes_json=?,
            colors_json=?,
            brand=?,
            gender=?,
            status=?,
            is_featured=?,
            updated_at=?
          WHERE id=?
        `).bind(
          sku || null,
          data.category_id ?? existing.category_id,
          data.name_en ?? existing.name_en,
          data.name_bn ?? existing.name_bn,
          data.description_en ?? existing.description_en,
          data.description_bn ?? existing.description_bn,
          data.price ?? existing.price,
          data.compare_price ?? existing.compare_price,
          imageUrl,
          JSON.stringify(images),
          totalStock,
          status === "published" ? 1 : 0,
          JSON.stringify(sizes),
          JSON.stringify(colors),
          data.brand ?? existing.brand,
          data.gender ?? existing.gender,
          status,
          data.is_featured === undefined
            ? existing.is_featured
            : (data.is_featured ? 1 : 0),
          now(),
          id
        ).run();

      } catch (error) {
        console.error("Product update failed:", error);
        throw error;
      }

      const updated = await env.DB.prepare(`
        SELECT stock FROM products WHERE id=?
      `).bind(id).first();

      return json({
        ok: true,
        id,
        sku,
        stock: updated?.stock ?? totalStock,
        variant_count: 0
      }, 200, origin);
    }

    // ADMIN DELETE PRODUCT (SOFT DELETE)
    if (adminProductMatch && method === "DELETE") {
      const admin = await requireAdmin(request, env);

      if (!admin) {
        return json({
          error: "Admin access required"
        }, 403, origin);
      }

      const result = await env.DB.prepare(`
        UPDATE products
        SET status='archived',active=0,updated_at=?
        WHERE id=?
      `).bind(now(), adminProductMatch[1]).run();

      if (!result.meta.changes) {
        return json({
          error: "Product not found"
        }, 404, origin);
      }

      return json({ ok: true }, 200, origin);
    }
        // ADMIN CATEGORY MANAGEMENT
    if (path === "/api/admin/categories" && method === "GET") {
      const admin = await requireAdmin(request, env);

      if (!admin) {
        return json({
          error: "Admin access required"
        }, 403, origin);
      }

      const result = await env.DB.prepare(`
        SELECT * FROM categories ORDER BY name_en
      `).all();

      return json({
        categories: result.results
      }, 200, origin);
    }

    if (path === "/api/admin/categories" && method === "POST") {
      const admin = await requireAdmin(request, env);

      if (!admin) {
        return json({
          error: "Admin access required"
        }, 403, origin);
      }

      const data = await body(request);
      const name = String(data.name_en || "").trim();
      const nameBn = String(data.name_bn || "").trim();
      const slug = slugify(data.slug || name);

      if (!name || !slug) {
        return json({
          error: "Category name required"
        }, 400, origin);
      }

      const duplicate = await env.DB.prepare(`
        SELECT id FROM categories
        WHERE LOWER(slug)=LOWER(?)
      `).bind(slug).first();

      if (duplicate) {
        return json({
          error: "Category slug already exists"
        }, 409, origin);
      }

      const id = randomId();

      await env.DB.prepare(`
        INSERT INTO categories(id,name_en,name_bn,slug)
        VALUES(?,?,?,?)
      `).bind(
        id,
        name,
        nameBn,
        slug
      ).run();

      return json({ ok: true, id }, 201, origin);
    }

    const adminCategoryMatch = path.match(/^\/api\/admin\/categories\/([^/]+)$/);
    if (adminCategoryMatch && method === "PATCH") {
      const admin = await requireAdmin(request, env);
      if (!admin) return json({ error: "Admin access required" }, 403, origin);
      const data = await body(request);
      const id = adminCategoryMatch[1];
      const old = await env.DB.prepare("SELECT * FROM categories WHERE id=?").bind(id).first();
      if (!old) return json({ error: "Category not found" }, 404, origin);
      const name = String(data.name_en ?? old.name_en).trim();
      const nameBn = String(data.name_bn ?? old.name_bn).trim();
      const slug = slugify(data.slug ?? old.slug);
      const activeValue = data.is_active ?? data.active;
      const isActive = activeValue === undefined ? old.is_active : (activeValue === false || activeValue === 0 ? 0 : 1);
      if (!name || !slug) return json({ error: "Category name and slug required" }, 400, origin);
      const duplicate = await env.DB.prepare("SELECT id FROM categories WHERE LOWER(slug)=LOWER(?) AND id!=?").bind(slug, id).first();
      if (duplicate) return json({ error: "Category slug already exists" }, 409, origin);
      await env.DB.prepare("UPDATE categories SET name_en=?,name_bn=?,slug=?,is_active=? WHERE id=?").bind(name, nameBn, slug, isActive, id).run();
      return json({ ok: true }, 200, origin);
    }

    if (adminCategoryMatch && method === "DELETE") {
      const admin = await requireAdmin(request, env);
      if (!admin) return json({ error: "Admin access required" }, 403, origin);
      const id = adminCategoryMatch[1];
      const category = await env.DB.prepare("SELECT id FROM categories WHERE id=?").bind(id).first();
      if (!category) return json({ error: "Category not found" }, 404, origin);
      await env.DB.batch([
        env.DB.prepare("UPDATE products SET category_id=NULL,updated_at=? WHERE category_id=?").bind(now(), id),
        env.DB.prepare("DELETE FROM categories WHERE id=?").bind(id)
      ]);
      return json({ ok: true }, 200, origin);
    }

    // ADMIN LOYALTY OVERVIEW
    if (path === "/api/admin/loyalty" && method === "GET") {
      const admin=await requireAdmin(request,env);
      if(!admin)return json({error:"Admin access required"},403,origin);
      await ensureLoyaltyTables(env);
      const result=await env.DB.prepare(`
        SELECT u.id,u.name,u.email,
          COALESCE((SELECT SUM(lt.points) FROM loyalty_transactions lt WHERE lt.user_id=u.id),0)
          - COALESCE((SELECT SUM(lr.points) FROM loyalty_redemptions lr WHERE lr.user_id=u.id),0) AS loyalty_points,
          COALESCE((SELECT SUM(o.total) FROM orders o WHERE o.user_id=u.id AND LOWER(o.status)='delivered'),0) AS lifetime_value,
          COALESCE((SELECT COUNT(*) FROM orders o WHERE o.user_id=u.id AND LOWER(o.status)='delivered'),0) AS delivered_orders
        FROM users u WHERE u.role='customer'
        ORDER BY lifetime_value DESC
      `).all();
      return json({
        customers:(result.results||[]).map(customer=>({
          ...customer,
          loyalty_points:Number(customer.loyalty_points||0),
          lifetime_value:Number(customer.lifetime_value||0),
          delivered_orders:Number(customer.delivered_orders||0),
          membership_level:loyaltyLevel(customer.lifetime_value)
        })),
        rules:{points_per_100:1,silver:5000,gold:25000,platinum:75000}
      },200,origin);
    }

    // ADMIN LOYALTY POINT ADJUSTMENTS AND AUDIT HISTORY
    const adminLoyaltyMatch=path.match(/^\/api\/admin\/customers\/([^/]+)\/loyalty(?:\/(history))?$/);
    if(adminLoyaltyMatch){
      const admin=await requireAdmin(request,env);
      if(!admin)return json({error:"Admin access required"},403,origin);
      await ensureLoyaltyTables(env);
      await env.DB.prepare(`
        CREATE TABLE IF NOT EXISTS loyalty_adjustments(
          id TEXT PRIMARY KEY,user_id TEXT NOT NULL,points_delta INTEGER NOT NULL,
          reason TEXT NOT NULL,admin_id TEXT NOT NULL,created_at TEXT NOT NULL
        )
      `).run();
      const requestedCustomerId=decodeURIComponent(adminLoyaltyMatch[1]).trim();
      const requestData=method==="POST" ? await body(request) : {};
      let customer=await env.DB.prepare("SELECT id,name,email FROM users WHERE LOWER(TRIM(id))=LOWER(?) AND LOWER(TRIM(role))='customer'").bind(requestedCustomerId).first();
      if(!customer && method==="POST" && requestData.customer_email){
        customer=await env.DB.prepare("SELECT id,name,email FROM users WHERE LOWER(TRIM(email))=LOWER(TRIM(?)) AND LOWER(TRIM(role))='customer'").bind(String(requestData.customer_email)).first();
      }
      if(!customer)return json({error:"Customer not found for the supplied customer ID/email"},404,origin);
      const customerId=customer.id;
      if(adminLoyaltyMatch[2] && method==="GET"){
        const history=await env.DB.prepare(`
          SELECT id,'earned' AS type,points AS points_delta,'Delivered order rewards' AS reason,created_at,order_id FROM loyalty_transactions WHERE user_id=?
          UNION ALL
          SELECT id,'redeemed' AS type,-points AS points_delta,'Checkout points redemption' AS reason,created_at,order_id FROM loyalty_redemptions WHERE user_id=?
          UNION ALL
          SELECT id,'adjustment' AS type,points_delta,reason,created_at,NULL AS order_id FROM loyalty_adjustments WHERE user_id=?
          ORDER BY created_at DESC LIMIT 100
        `).bind(customerId,customerId,customerId).all();
        return json({customer,history:history.results||[]},200,origin);
      }
      if(!adminLoyaltyMatch[2] && method==="POST"){
        const data=requestData;
        const pointsDelta=Number(data.points_delta);
        const reason=String(data.reason||"").trim();
        if(!Number.isSafeInteger(pointsDelta)||pointsDelta===0||Math.abs(pointsDelta)>100000)
          return json({error:"Points adjustment must be a whole number from -100000 to 100000, excluding zero"},400,origin);
        if(!reason||reason.length>240)return json({error:"Please provide a reason (up to 240 characters)"},400,origin);
        const earned=await env.DB.prepare("SELECT COALESCE(SUM(points),0) AS total FROM loyalty_transactions WHERE user_id=?").bind(customerId).first();
        const redeemed=await env.DB.prepare("SELECT COALESCE(SUM(points),0) AS total FROM loyalty_redemptions WHERE user_id=?").bind(customerId).first();
        const adjusted=await env.DB.prepare("SELECT COALESCE(SUM(points_delta),0) AS total FROM loyalty_adjustments WHERE user_id=?").bind(customerId).first();
        const balance=Number(earned?.total||0)-Number(redeemed?.total||0)+Number(adjusted?.total||0);
        if(balance+pointsDelta<0)return json({error:"This adjustment would make the customer's points balance negative"},400,origin);
        const id=randomId();
        await env.DB.prepare("INSERT INTO loyalty_adjustments(id,user_id,points_delta,reason,admin_id,created_at) VALUES(?,?,?,?,?,?)")
          .bind(id,customerId,pointsDelta,reason,admin.id,now()).run();
        return json({ok:true,adjustment:{id,points_delta:pointsDelta,reason},balance:balance+pointsDelta},201,origin);
      }
      return json({error:"Method not allowed"},405,origin);
    }

    // ADMIN CUSTOMERS
    if (path === "/api/admin/customers" && method === "GET") {
      const admin = await requireAdmin(request, env);

      if (!admin) {
        return json({
          error: "Admin access required"
        }, 403, origin);
      }

      await ensureLoyaltyTables(env);
      const result = await env.DB.prepare(`
        SELECT u.id,u.name,u.email,u.phone,u.created_at,
          COALESCE((SELECT COUNT(*) FROM orders o WHERE o.user_id=u.id AND LOWER(o.status)!='cancelled'),0) AS total_orders,
          COALESCE((SELECT SUM(o.total) FROM orders o WHERE o.user_id=u.id AND LOWER(o.status)!='cancelled'),0) AS total_spent,
          COALESCE((SELECT SUM(lt.points) FROM loyalty_transactions lt WHERE lt.user_id=u.id),0) AS points_earned,
          COALESCE((SELECT SUM(lr.points) FROM loyalty_redemptions lr WHERE lr.user_id=u.id),0) AS points_redeemed,
          COALESCE((SELECT SUM(la.points_delta) FROM loyalty_adjustments la WHERE la.user_id=u.id),0) AS points_adjusted,
          COALESCE((SELECT SUM(lt.points) FROM loyalty_transactions lt WHERE lt.user_id=u.id),0)
          - COALESCE((SELECT SUM(lr.points) FROM loyalty_redemptions lr WHERE lr.user_id=u.id),0)
          + COALESCE((SELECT SUM(la.points_delta) FROM loyalty_adjustments la WHERE la.user_id=u.id),0) AS loyalty_points,
          COALESCE((SELECT SUM(o.total) FROM orders o WHERE o.user_id=u.id AND LOWER(o.status)='delivered'),0) AS lifetime_value,
          COALESCE((SELECT COUNT(*) FROM orders o WHERE o.user_id=u.id AND LOWER(o.status)='delivered'),0) AS delivered_orders
         FROM users u WHERE u.role='customer'
         ORDER BY u.created_at DESC
       `).all();
       const ranked=(result.results||[]).sort((a,b)=>Number(b.lifetime_value||0)-Number(a.lifetime_value||0));
       const customers=ranked.map((customer,index)=>({
         ...customer,
         loyalty_points:Number(customer.loyalty_points||0),
         points_earned:Number(customer.points_earned||0),
         points_redeemed:Number(customer.points_redeemed||0),
         lifetime_value:Number(customer.lifetime_value||0),
         delivered_orders:Number(customer.delivered_orders||0),
         repeat_customer:Number(customer.delivered_orders||0)>=2,
         customer_rank:index+1,
         membership_level:loyaltyLevel(customer.lifetime_value)
       }));
       const membership_summary={Starter:0,Silver:0,Gold:0,Platinum:0};
       for(const customer of customers)membership_summary[customer.membership_level]=(membership_summary[customer.membership_level]||0)+1;
       const summary={
         total_customers:customers.length,
         repeat_customers:customers.filter(c=>c.repeat_customer).length,
         total_points_earned:customers.reduce((sum,c)=>sum+c.points_earned,0),
         total_points_redeemed:customers.reduce((sum,c)=>sum+c.points_redeemed,0),
         membership_summary
       };
       return json({customers,loyalty_summary:summary},200,origin);
    }

    // ADMIN ORDERS
    if (path === "/api/admin/orders" && method === "GET") {
      const admin = await requireAdmin(request, env);

      if (!admin) {
        return json({
          error: "Admin access required"
        }, 403, origin);
      }

      const result = await env.DB.prepare(`
        SELECT o.*,u.email AS customer_email
        FROM orders o
        LEFT JOIN users u ON u.id=o.user_id
        LEFT JOIN order_archives oa ON oa.order_id=o.id
        WHERE oa.order_id IS NULL
        ORDER BY o.created_at DESC
        LIMIT 500
      `).all();

      const orders = [];

      for (const order of result.results || []) {
        const [items, history] = await Promise.all([
          env.DB.prepare(`
            SELECT * FROM order_items WHERE order_id=?
          `).bind(order.id).all(),

          env.DB.prepare(`
            SELECT *
            FROM order_status_history
            WHERE order_id=?
            ORDER BY created_at
          `).bind(order.id).all()
        ]);

        orders.push({
          ...order,
          items: items.results || [],
          history: history.results || []
        });
      }

      return json({ orders }, 200, origin);
    }

    
    // ADMIN ARCHIVE COMPLETED ORDER HISTORY
    const archiveOrderMatch =
      path.match(/^\/api\/admin\/orders\/([^/]+)\/archive$/);

    if (archiveOrderMatch && method === "POST") {
      const admin = await requireAdmin(request, env);
      if (!admin) {
        return json({ error: "Admin access required" }, 403, origin);
      }

      const order = await env.DB.prepare(`
        SELECT id,status FROM orders WHERE id=?
      `).bind(archiveOrderMatch[1]).first();

      if (!order) {
        return json({ error: "Order not found" }, 404, origin);
      }

      if (!["delivered","cancelled"].includes(String(order.status || "").toLowerCase())) {
        return json({
          error: "Only delivered or cancelled orders can be removed from history."
        }, 409, origin);
      }

      await env.DB.prepare(`
        INSERT OR IGNORE INTO order_archives (order_id,archived_at,archived_by)
        VALUES (?,?,?)
      `).bind(order.id, now(), admin.id).run();

      return json({ ok: true, archived: true }, 200, origin);
    }

    // ADMIN RESTORE ARCHIVED ORDER HISTORY
    const restoreOrderMatch =
      path.match(/^\/api\/admin\/orders\/([^/]+)\/restore$/);

    if (restoreOrderMatch && method === "POST") {
      const admin = await requireAdmin(request, env);
      if (!admin) {
        return json({ error: "Admin access required" }, 403, origin);
      }

      await env.DB.prepare(`
        DELETE FROM order_archives WHERE order_id=?
      `).bind(restoreOrderMatch[1]).run();

      return json({ ok: true, restored: true }, 200, origin);
    }

    // ADMIN DIRECT CANCEL NEW ORDER
    const adminOrderCancelMatch =
      path.match(/^\/api\/admin\/orders\/([^/]+)\/cancel$/);

    if (adminOrderCancelMatch && method === "POST") {
      const admin = await requireAdmin(request, env);

      if (!admin) {
        return json({
          error: "Admin access required"
        }, 403, origin);
      }

      const orderId = adminOrderCancelMatch[1];
      const data = await body(request);

      const reason = String(data.reason || "").trim();
      const otherReason = String(data.other_reason || "").trim();

      const allowedReasons = [
        "Out of stock",
        "Price issue",
        "Delivery issue",
        "Customer info incomplete",
        "Other"
      ];

      if (!allowedReasons.includes(reason)) {
        return json({
          error: "Please select a valid cancellation reason"
        }, 400, origin);
      }

      if (reason === "Other" && !otherReason) {
        return json({
          error: "Please enter the cancellation reason"
        }, 400, origin);
      }

      if (otherReason.length > 500) {
        return json({
          error: "Cancellation reason is too long"
        }, 400, origin);
      }

      const order = await env.DB.prepare(`
        SELECT id,order_code,status
        FROM orders
        WHERE id=?
      `).bind(orderId).first();

      if (!order) {
        return json({
          error: "Order not found"
        }, 404, origin);
      }

      if (order.status !== "new") {
        return json({
          error: "Only new orders can be cancelled from this popup"
        }, 409, origin);
      }

      const cancellationReason = reason === "Other"
        ? `Other: ${otherReason}`
        : reason;

      const cancelledAt = now();

      // Claim the order first. Only one admin can cancel it.
      const claim = await env.DB.prepare(`
        UPDATE orders
        SET status='cancelled',
            cancellation_reason=?,
            updated_at=?
        WHERE id=? AND status='new'
      `).bind(
        cancellationReason,
        cancelledAt,
        orderId
      ).run();

      if (!claim.meta.changes) {
        return json({
          error: "This order has already been updated. Please refresh."
        }, 409, origin);
      }

      // Restore the stock once, after successfully claiming the order.
      try {
        const items = await env.DB.prepare(`
          SELECT product_id,quantity,variant_id
          FROM order_items
          WHERE order_id=?
        `).bind(orderId).all();

        const stockStatements = [];

        for (const item of items.results || []) {
          if (!item.product_id) continue;

          // Restore old variant stock only for historical variant orders.
          if (item.variant_id) {
            stockStatements.push(
              env.DB.prepare(`
                UPDATE product_variants
                SET stock=stock+?,
                    updated_at=?
                WHERE id=? AND product_id=?
              `).bind(
                item.quantity,
                cancelledAt,
                item.variant_id,
                item.product_id
              )
            );
          }

          // Restore the main product stock.
          stockStatements.push(
            env.DB.prepare(`
              UPDATE products
              SET stock=stock+?,
                  updated_at=?
              WHERE id=?
            `).bind(
              item.quantity,
              cancelledAt,
              item.product_id
            )
          );
        }

        if (stockStatements.length) {
          await env.DB.batch(stockStatements);
        }
      } catch (stockError) {
        console.error(
          "Order cancelled but stock restoration failed:",
          stockError
        );

        return json({
          error: "Order was cancelled, but stock restoration needs admin review"
        }, 500, origin);
      }

      try {
        await addHistory(
          env,
          orderId,
          "new",
          "cancelled",
          admin.id,
          "admin",
          `Cancelled by admin. Reason: ${cancellationReason}`
        );
      } catch (historyError) {
        console.error(
          "Cancellation history save failed:",
          historyError
        );
      }

      return json({
        ok: true,
        status: "cancelled",
        cancellation_reason: cancellationReason,
        message: "Order cancelled successfully"
      }, 200, origin);
    }

    // ADMIN UPDATE ORDER STATUS
    const adminOrderMatch =
      path.match(/^\/api\/admin\/orders\/([^/]+)$/);

    if (adminOrderMatch && method === "PATCH") {
      const admin = await requireAdmin(request, env);

      if (!admin) {
        return json({
          error: "Admin access required"
        }, 403, origin);
      }

      const data = await body(request);
      const status = String(data.status || "");

      const allowed = [
        "accepted",
        "processing",
        "shipped",
        "delivered"
      ];

      if (!allowed.includes(status)) {
        return json({
          error: "Invalid order status"
        }, 400, origin);
      }

      const order = await env.DB.prepare(`
        SELECT * FROM orders WHERE id=?
      `).bind(adminOrderMatch[1]).first();

      if (!order) {
        return json({
          error: "Order not found"
        }, 404, origin);
      }

      if (["cancelled", "delivered"].includes(order.status)) {
        return json({
          error: "This order cannot be updated"
        }, 400, origin);
      }

      const nextStatus = ({
        new: "accepted",
        accepted: "processing",
        processing: "shipped",
        shipped: "delivered"
      })[String(order.status || "").toLowerCase()];

      if (!nextStatus || status !== nextStatus) {
        return json({
          error: "Order status must follow Accepted → Processing → Shipped → Delivered."
        }, 409, origin);
      }

      const pendingCancellation = await env.DB.prepare(`
        SELECT id FROM cancellation_requests
        WHERE order_id=? AND status='pending'
        LIMIT 1
      `).bind(order.id).first();

      if (pendingCancellation) {
        return json({
          error: "A cancellation request is pending. Review it before changing the order status."
        }, 409, origin);
      }

      const result = await env.DB.prepare(`
        UPDATE orders
        SET status=?
        WHERE id=? AND status=?
      `).bind(
        status,
        order.id,
        order.status
      ).run();

      if (!result.meta.changes) {
        return json({
          error: "Order status changed. Refresh and try again."
        }, 409, origin);
      }

      if (String(status).toLowerCase()==="delivered" && order.user_id) {
        try {
          await ensureLoyaltyTables(env);
          const points=Math.floor(Math.max(0,Number(order.total||0))/100);
          if(points>0){
            await env.DB.prepare(`
              INSERT OR IGNORE INTO loyalty_transactions
                (id,user_id,order_id,points,order_total,created_at)
              VALUES(?,?,?,?,?,?)
            `).bind(randomId(),order.user_id,order.id,points,Number(order.total||0),now()).run();
          }
        } catch(loyaltyError) {
          console.error("Loyalty points award failed:",loyaltyError);
        }
      }

      try {
        await addHistory(
          env,
          order.id,
          order.status,
          status,
          admin.id,
          "admin",
          String(data.note || "")
        );
      } catch (error) {
        console.error("Order history save failed:", error);
      }

      return json({
        ok: true,
        status
      }, 200, origin);
    }

    // ADMIN CANCELLATION REQUEST LIST
    if (
      path === "/api/admin/cancellation-requests" &&
      method === "GET"
    ) {
      const admin = await requireAdmin(request, env);

      if (!admin) {
        return json({
          error: "Admin access required"
        }, 403, origin);
      }

      const result = await env.DB.prepare(`
        SELECT cr.*,
               o.order_code,
               o.total,
               o.status AS order_status,
               o.customer_name,
               o.phone,
               o.address,
               u.email AS customer_email
        FROM cancellation_requests cr
        JOIN orders o ON o.id=cr.order_id
        LEFT JOIN users u ON u.id=cr.user_id
        ORDER BY cr.created_at DESC
      `).all();

      return json({
        requests: result.results
      }, 200, origin);
    }

    // ADMIN REVIEW CANCELLATION
    const adminCancelMatch =
      path.match(/^\/api\/admin\/cancellation-requests\/([^/]+)$/);

    if (adminCancelMatch && method === "PATCH") {
      const admin = await requireAdmin(request, env);

      if (!admin) {
        return json({
          error: "Admin access required"
        }, 403, origin);
      }

      const data = await body(request);
      const decision = String(data.decision || "");

      if (!["approve", "reject"].includes(decision)) {
        return json({
          error: "Decision must be approve or reject"
        }, 400, origin);
      }

      const cancellation = await env.DB.prepare(`
        SELECT * FROM cancellation_requests WHERE id=?
      `).bind(adminCancelMatch[1]).first();

      if (!cancellation) {
        return json({
          error: "Cancellation request not found"
        }, 404, origin);
      }

      if (cancellation.status !== "pending") {
        return json({
          error: "This request has already been reviewed"
        }, 409, origin);
      }

      const order = await env.DB.prepare(`
        SELECT * FROM orders WHERE id=?
      `).bind(cancellation.order_id).first();

      if (!order) {
        return json({
          error: "Order not found"
        }, 404, origin);
      }

      if (["cancelled", "delivered"].includes(order.status)) {
        return json({
          error: "This order can no longer be cancelled"
        }, 409, origin);
      }

      // Use a unique review timestamp as an idempotency guard for stock updates.
      const reviewedAt = new Date(
        Date.now() + (crypto.getRandomValues(new Uint16Array(1))[0] % 1000)
      ).toISOString();
      const note = String(data.admin_note || "").trim().slice(0, 1000);

      if (decision === "reject") {
        const result = await env.DB.batch([
          env.DB.prepare(`
            UPDATE cancellation_requests
            SET status='rejected', admin_note=?, reviewed_at=?
            WHERE id=? AND status='pending'
              AND EXISTS (
                SELECT 1 FROM orders
                WHERE id=? AND status=?
              )
          `).bind(note, reviewedAt, cancellation.id, order.id, order.status),
          env.DB.prepare(`
            UPDATE orders
            SET cancellation_request_status='rejected',
                cancellation_reviewed_at=?
            WHERE id=? AND status=?
              AND EXISTS (
                SELECT 1 FROM cancellation_requests
                WHERE id=? AND status='rejected' AND reviewed_at=?
              )
          `).bind(reviewedAt, order.id, order.status, cancellation.id, reviewedAt)
        ]);

        if (!result[0]?.meta?.changes || !result[1]?.meta?.changes) {
          return json({
            error: "The order or request changed. Refresh and try again."
          }, 409, origin);
        }

        try {
          await addHistory(
            env,
            order.id,
            order.status,
            order.status,
            admin.id,
            "admin",
            note || "Cancellation rejected"
          );
        } catch (error) {
          console.error("Cancellation history failed:", error);
        }

        return json({
          ok: true,
          decision: "reject"
        }, 200, origin);
      }

      const items = await env.DB.prepare(`
        SELECT product_id,quantity,variant_id
        FROM order_items
        WHERE order_id=?
      `).bind(order.id).all();

      const statements = [
        env.DB.prepare(`
          UPDATE cancellation_requests
          SET status='approved', admin_note=?, reviewed_at=?
          WHERE id=? AND status='pending'
            AND EXISTS (
              SELECT 1 FROM orders
              WHERE id=? AND status=?
            )
        `).bind(note, reviewedAt, cancellation.id, order.id, order.status)
      ];

      for (const item of items.results || []) {
        if (!item.product_id) continue;

        // Keep compatibility with historical variant-linked order rows.
        if (item.variant_id) {
          statements.push(
            env.DB.prepare(`
              UPDATE product_variants
              SET stock=stock+?, updated_at=?
              WHERE id=? AND product_id=?
                AND EXISTS (
                  SELECT 1 FROM cancellation_requests
                  WHERE id=? AND status='approved' AND reviewed_at=?
                )
            `).bind(
              item.quantity,
              reviewedAt,
              item.variant_id,
              item.product_id,
              cancellation.id,
              reviewedAt
            )
          );
        }

        statements.push(
          env.DB.prepare(`
            UPDATE products
            SET stock=stock+?, updated_at=?
            WHERE id=?
              AND EXISTS (
                SELECT 1 FROM cancellation_requests
                WHERE id=? AND status='approved' AND reviewed_at=?
              )
          `).bind(
            item.quantity,
            reviewedAt,
            item.product_id,
            cancellation.id,
            reviewedAt
          )
        );
      }

      statements.push(
        env.DB.prepare(`
          UPDATE orders
          SET status='cancelled',
              cancellation_request_status='approved',
              cancellation_reviewed_at=?,
              cancellation_reason=?
          WHERE id=? AND status=?
            AND EXISTS (
              SELECT 1 FROM cancellation_requests
              WHERE id=? AND status='approved' AND reviewed_at=?
            )
        `).bind(
          reviewedAt,
          cancellation.reason,
          order.id,
          order.status,
          cancellation.id,
          reviewedAt
        )
      );

      try {
        const results = await env.DB.batch(statements);
        const requestClaimed = results[0]?.meta?.changes;
        const orderUpdated = results[results.length - 1]?.meta?.changes;

        if (!requestClaimed || !orderUpdated) {
          return json({
            error: "The order or request changed. Refresh and check its current status."
          }, 409, origin);
        }
      } catch (error) {
        console.error("Atomic cancellation approval failed:", error);
        return json({
          error: "Cancellation could not be completed. No stock changes were saved; please retry."
        }, 500, origin);
      }

      try {
        await addHistory(
          env,
          order.id,
          order.status,
          "cancelled",
          admin.id,
          "admin",
          note || "Cancellation approved"
        );
      } catch (error) {
        console.error("Cancellation history failed:", error);
      }

      return json({
        ok: true,
        decision: "approve"
      }, 200, origin);
    }

    // ADMIN NOTIFICATIONS
    if (path === "/api/admin/notifications" && method === "GET") {
      const admin = await requireAdmin(request, env);

      if (!admin) {
        return json({
          error: "Admin access required"
        }, 403, origin);
      }

      const result = await env.DB.prepare(`
        SELECT *
        FROM admin_notifications
        ORDER BY created_at DESC
        LIMIT 100
      `).all();

      return json({
        notifications: result.results
      }, 200, origin);
    }

    // MARK ALL NOTIFICATIONS AS READ
    if (
      path === "/api/admin/notifications/read-all" &&
      method === "PATCH"
    ) {
      const admin = await requireAdmin(request, env);

      if (!admin) {
        return json({
          error: "Admin access required"
        }, 403, origin);
      }

      await env.DB.prepare(`
        UPDATE admin_notifications SET is_read=1
      `).run();

      return json({ ok: true }, 200, origin);
    }

    const notificationReadMatch = path.match(/^\/api\/admin\/notifications\/([^/]+)\/read$/);
    if (notificationReadMatch && method === "PATCH") {
      const admin = await requireAdmin(request, env);
      if (!admin) return json({ error: "Admin access required" }, 403, origin);
      const result = await env.DB.prepare("UPDATE admin_notifications SET is_read=1 WHERE id=?").bind(notificationReadMatch[1]).run();
      if (!result.meta.changes) return json({ error: "Notification not found" }, 404, origin);
      return json({ ok: true }, 200, origin);
    }

    // CHECK COUPON
    if (path === "/api/coupons/check" && method === "POST") {
      const data = await body(request);
      const code = String(data.code || "").trim().toUpperCase();

      if (!code) {
        return json({
          valid: false,
          error: "Coupon code required"
        }, 400, origin);
      }

      const coupon = await env.DB.prepare(`
        SELECT *
        FROM coupons
        WHERE UPPER(code)=?
          AND active=1
          AND (
            expires_at IS NULL
            OR expires_at=''
            OR expires_at>?
          )
      `).bind(code, now()).first();

      if (!coupon) {
        return json({
          valid: false,
          error: "Invalid or expired coupon"
        }, 404, origin);
      }

      return json({
        valid: true,
        code: coupon.code,
        discount_percent: coupon.discount_percent
      }, 200, origin);
    }

    // ADMIN COUPONS LIST
    if (path === "/api/admin/coupons" && method === "GET") {
      const admin = await requireAdmin(request, env);

      if (!admin) {
        return json({
          error: "Admin access required"
        }, 403, origin);
      }

      const result = await env.DB.prepare(`
        SELECT *
        FROM coupons
        ORDER BY code
      `).all();

      return json({
        coupons: result.results
      }, 200, origin);
    }

    // ADMIN CREATE COUPON
    if (path === "/api/admin/coupons" && method === "POST") {
      const admin = await requireAdmin(request, env);

      if (!admin) {
        return json({
          error: "Admin access required"
        }, 403, origin);
      }

      const data = await body(request);
      const code = String(data.code || "").trim().toUpperCase();
      const discount = Number(data.discount_percent);

      if (
        !code ||
        !Number.isFinite(discount) ||
        discount < 1 ||
        discount > 100
      ) {
        return json({
          error: "Valid code and discount from 1 to 100 required"
        }, 400, origin);
      }

      const duplicate = await env.DB.prepare(`
        SELECT id FROM coupons WHERE UPPER(code)=?
      `).bind(code).first();

      if (duplicate) {
        return json({
          error: "Coupon code already exists"
        }, 409, origin);
      }

      await env.DB.prepare(`
        INSERT INTO coupons
        (id,code,discount_percent,active,expires_at)
        VALUES(?,?,?,?,?)
      `).bind(
        randomId(),
        code,
        discount,
        data.active === false ? 0 : 1,
        data.expires_at || null
      ).run();

      return json({ ok: true }, 201, origin);
    }

    const adminCouponMatch = path.match(/^\/api\/admin\/coupons\/([^/]+)$/);
    if (adminCouponMatch && method === "PATCH") {
      const admin = await requireAdmin(request, env);
      if (!admin) return json({ error: "Admin access required" }, 403, origin);
      const id = adminCouponMatch[1];
      const old = await env.DB.prepare("SELECT * FROM coupons WHERE id=?").bind(id).first();
      if (!old) return json({ error: "Coupon not found" }, 404, origin);
      const data = await body(request);
      const code = String(data.code ?? old.code).trim().toUpperCase();
      const discount = Number(data.discount_percent ?? old.discount_percent);
      const active = data.active === undefined ? old.active : (data.active === false || data.active === 0 ? 0 : 1);
      const expiresAt = data.expires_at === undefined ? old.expires_at : (data.expires_at || null);
      if (!code || !Number.isFinite(discount) || discount < 1 || discount > 100) {
        return json({ error: "Valid code and discount from 1 to 100 required" }, 400, origin);
      }
      const duplicate = await env.DB.prepare("SELECT id FROM coupons WHERE UPPER(code)=? AND id!=?").bind(code, id).first();
      if (duplicate) return json({ error: "Coupon code already exists" }, 409, origin);
      await env.DB.prepare("UPDATE coupons SET code=?,discount_percent=?,active=?,expires_at=? WHERE id=?").bind(code, discount, active, expiresAt, id).run();
      return json({ ok: true }, 200, origin);
    }

    // CUSTOMER REVIEWS - PUBLIC LIST
    if (path === "/api/reviews" && method === "GET") {
      const productId = url.searchParams.get("product_id");

      if (!productId) {
        return json({
          error: "Product ID required"
        }, 400, origin);
      }

      const result = await env.DB.prepare(`
        SELECT r.id,
               r.product_id,
               r.rating,
               r.comment,
               r.created_at,
               u.name AS customer_name
        FROM reviews r
        JOIN users u ON u.id=r.user_id
        WHERE r.product_id=?
          AND r.status='approved'
        ORDER BY r.created_at DESC
      `).bind(productId).all();

      return json({
        reviews: result.results
      }, 200, origin);
    }

    // CUSTOMER SUBMIT REVIEW
    if (path === "/api/reviews" && method === "POST") {
      const user = await requireUser(request, env);

      if (!user) {
        return json({
          error: "Unauthorized"
        }, 401, origin);
      }

      const data = await body(request);
      const productId = String(data.product_id || "");
      const rating = Number(data.rating);
      const comment = String(data.comment || "").trim();

      if (
        !productId ||
        !Number.isInteger(rating) ||
        rating < 1 ||
        rating > 5
      ) {
        return json({
          error: "Product and rating from 1 to 5 required"
        }, 400, origin);
      }

      if (comment.length > 2000) {
        return json({
          error: "Review comment is too long"
        }, 400, origin);
      }

      const product = await env.DB.prepare(`
        SELECT id
        FROM products
        WHERE id=? AND status='published' AND active=1
      `).bind(productId).first();

      if (!product) {
        return json({
          error: "Product not found"
        }, 404, origin);
      }

      await env.DB.prepare(`
        INSERT INTO reviews
        (id,product_id,user_id,rating,comment,status,created_at)
        VALUES(?,?,?,?,?,'pending',?)
      `).bind(
        randomId(),
        productId,
        user.id,
        rating,
        comment,
        now()
      ).run();

      return json({
        ok: true,
        message: "Review submitted for approval"
      }, 201, origin);
    }

    // UNKNOWN ROUTE
    return json({
      error: "API route not found",
      path
    }, 404, origin);

  } catch (error) {
    // Keep technical details in server logs, not public responses.
    console.error("NOORAA API ERROR:", error);

    return json({
      error: "Server error. Please try again."
    }, 500, origin);
  }
}


// ======================================
// CLOUDFLARE WORKER EXPORT
// ======================================

export default {
  async fetch(request, env) {
    return handle(request, env);
  }
};
