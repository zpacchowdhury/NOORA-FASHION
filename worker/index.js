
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
    .replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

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

  return await env.DB.prepare(
    "SELECT id,name,email,phone,role,created_at FROM users WHERE id=?"
  ).bind(payload.sub).first();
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

async function notifyAdmin(env, type, title, message, relatedId = "") {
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


// PRODUCT VARIANT HELPERS

function normalizeVariants(input) {
  if (!Array.isArray(input)) {
    throw new Error("Variants must be an array");
  }

  const seen = new Set();

  return input.map((item) => {
    const size = String(item.size || "").trim();
    const color = String(item.color || "").trim();
    const stock = Number(item.stock);
    const price = item.price === null ||
      item.price === undefined ||
      item.price === ""
        ? null
        : Number(item.price);

    if (!size || !color) {
      throw new Error("Every variant needs a size and color");
    }

    if (!Number.isInteger(stock) || stock < 0) {
      throw new Error("Variant stock must be a non-negative whole number");
    }

    if (price !== null && (!Number.isFinite(price) || price < 0)) {
      throw new Error("Invalid variant price");
    }

    const combo = `${size.toLowerCase()}::${color.toLowerCase()}`;

    if (seen.has(combo)) {
      throw new Error("Duplicate size and color combination");
    }

    seen.add(combo);

    return {
      id: randomId(),
      sku: String(item.sku || "").trim(),
      size,
      color,
      stock,
      price,
      is_active: item.is_active === false ? 0 : 1
    };
  });
}

async function saveProductVariants(
  env,
  productId,
  variants,
  productSku = ""
) {
  const cleanVariants = normalizeVariants(variants);

  const statements = [
    env.DB.prepare(
      "DELETE FROM product_variants WHERE product_id=?"
    ).bind(productId)
  ];

  const skuBase = String(productSku || `NR-${productId.slice(0, 8)}`)
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9-]+/g, "-");

  for (const variant of cleanVariants) {
    const generatedSku = [
      skuBase,
      variant.size,
      variant.color
    ].join("-")
      .toUpperCase()
      .replace(/[^A-Z0-9-]+/g, "-");

    const sku = variant.sku || generatedSku;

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

  await env.DB.batch(statements);

    const totalStock = cleanVariants.reduce(
    (sum, variant) => sum + variant.stock,
    0
  );

  await env.DB.prepare(
    "UPDATE products SET stock=? WHERE id=?"
  ).bind(totalStock, productId).run();

  return {
    count: cleanVariants.length,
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

// PRODUCT VARIANT HELPERS

function normalizeVariants(input, existingVariants = []) {
  if (!Array.isArray(input)) {
    throw new Error("Variants must be an array");
  }

  const existingMap = new Map(
    existingVariants.map(item => [
      `${item.size.toLowerCase()}::${item.color.toLowerCase()}`,
      item
    ])
  );

  const seen = new Set();
  const skuSeen = new Set();

  return input.map(item => {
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

    if (!Number.isInteger(stock) || stock < 0) {
      throw new Error("Variant stock must be a non-negative whole number");
    }

    if (price !== null && (!Number.isFinite(price) || price < 0)) {
      throw new Error("Invalid variant price");
    }

    const combo = `${size.toLowerCase()}::${color.toLowerCase()}`;

    if (seen.has(combo)) {
      throw new Error("Duplicate size and color combination");
    }

    seen.add(combo);

    const old = existingMap.get(combo);
    const sku = String(item.sku || old?.sku || "").trim().toUpperCase();

    if (sku && skuSeen.has(sku)) {
      throw new Error("Duplicate variant SKU");
    }

    if (sku) skuSeen.add(sku);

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

async function saveProductVariants(
  env,
  productId,
  variants,
  productSku = ""
) {
  const existingResult = await env.DB.prepare(
    "SELECT * FROM product_variants WHERE product_id=?"
  ).bind(productId).all();

  const existingVariants = existingResult.results || [];

  const cleanVariants = normalizeVariants(
    variants,
    existingVariants
  );

  const statements = [];

  const skuBase = String(
    productSku || `NR-${productId.slice(0, 8)}`
  )
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9-]+/g, "-");

  const activeIds = new Set();

  for (const variant of cleanVariants) {
    activeIds.add(variant.id);

    const generatedSku = [
      skuBase,
      variant.size,
      variant.color
    ].join("-")
      .toUpperCase()
      .replace(/[^A-Z0-9-]+/g, "-");

    const sku = variant.sku || generatedSku;

    const duplicate = await env.DB.prepare(
      "SELECT id FROM product_variants WHERE sku=? AND id!=?"
    ).bind(sku, variant.id).first();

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

  // Keep old variants for existing order references.
  // Removed combinations become inactive instead of being deleted.
  for (const old of existingVariants) {
    if (!activeIds.has(old.id)) {
      statements.push(
        env.DB.prepare(`
          UPDATE product_variants
          SET is_active=0, stock=0, updated_at=?
          WHERE id=? AND product_id=?
        `).bind(now(), old.id, productId)
      );
    }
  }

  if (statements.length > 0) {
    await env.DB.batch(statements);
  }

  const totalStock = cleanVariants
    .filter(item => item.is_active === 1)
    .reduce((sum, item) => sum + item.stock, 0);

  await env.DB.prepare(
    "UPDATE products SET stock=? WHERE id=?"
  ).bind(totalStock, productId).run();

  return {
    count: cleanVariants.length,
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

  if (!env.DB) return json({ error: "Database binding DB missing" }, 500, origin);
  if (!env.JWT_SECRET) return json({ error: "JWT_SECRET missing" }, 500, origin);

  try {
    // HEALTH
    if (path === "/api/health" && method === "GET") {
      return json({ ok: true, service: "NOORAA API" }, 200, origin);
    }

    if (path === "/api/db-check" && method === "GET") {
      const result = await env.DB.prepare(
        "SELECT name FROM sqlite_master WHERE type='table' ORDER BY name"
      ).all();

      return json({ ok: true, tables: result.results }, 200, origin);
    }

    // FIRST ADMIN SETUP
    if (path === "/api/setup-admin" && method === "POST") {
      const setupKey = request.headers.get("X-Setup-Key");

      if (!env.ADMIN_SETUP_KEY ||
          !safeEqual(setupKey, env.ADMIN_SETUP_KEY)) {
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

      const existingAdmin = await env.DB.prepare(
        "SELECT id FROM users WHERE role='admin' LIMIT 1"
      ).first();

      if (existingAdmin) {
        return json({ error: "Admin already exists" }, 409, origin);
      }

      const salt = b64(crypto.getRandomValues(new Uint8Array(16)));
      const passwordHash = await hashPassword(password, salt);

      const id = randomId();

      await env.DB.prepare(`
        INSERT INTO users
        (id,name,email,phone,password_hash,password_salt,role,created_at)
        VALUES(?,?,?,?,?,?,?,?)
      `).bind(
        id, name, email, "", passwordHash, salt, "admin", now()
      ).run();

      return json({ ok: true, message: "Admin created" }, 201, origin);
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

      const existing = await env.DB.prepare(
        "SELECT id FROM users WHERE email=?"
      ).bind(email).first();

      if (existing) {
        return json({ error: "Email already registered" }, 409, origin);
      }

      const salt = b64(crypto.getRandomValues(new Uint8Array(16)));
      const passwordHash = await hashPassword(password, salt);
      const id = randomId();

      await env.DB.prepare(`
        INSERT INTO users
        (id,name,email,phone,password_hash,password_salt,role,created_at)
        VALUES(?,?,?,?,?,?,?,?)
      `).bind(
        id, name, email, phone, passwordHash, salt, "customer", now()
      ).run();

      const user = {
        id, name, email, phone, role: "customer"
      };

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

      const user = await env.DB.prepare(
        "SELECT * FROM users WHERE email=?"
      ).bind(email).first();

      if (!user) {
        return json({ error: "Invalid email or password" }, 401, origin);
      }

      const passwordHash = await hashPassword(
        password,
        user.password_salt
      );

      if (!safeEqual(passwordHash, user.password_hash)) {
        return json({ error: "Invalid email or password" }, 401, origin);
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

    // CURRENT USER
    if (path === "/api/me" && method === "GET") {
      const user = await requireUser(request, env);
      if (!user) return json({ error: "Unauthorized" }, 401, origin);
      return json({ user }, 200, origin);
    }

    // PROFILE
    if (path === "/api/profile" && method === "PATCH") {
      const user = await requireUser(request, env);
      if (!user) return json({ error: "Unauthorized" }, 401, origin);

      const data = await body(request);
      const name = String(data.name || "").trim();
      const phone = String(data.phone || "").trim();

      if (!name) return json({ error: "Name required" }, 400, origin);

      await env.DB.prepare(
        "UPDATE users SET name=?,phone=? WHERE id=?"
      ).bind(name, phone, user.id).run();

      return json({ ok: true }, 200, origin);
    }

    // CHANGE PASSWORD
    if (path === "/api/password" && method === "PATCH") {
      const user = await requireUser(request, env);
      if (!user) return json({ error: "Unauthorized" }, 401, origin);

      const data = await body(request);
      const oldPassword = String(data.old_password || "");
      const newPassword = String(data.new_password || "");

      if (newPassword.length < 8) {
        return json({ error: "New password must be at least 8 characters" }, 400, origin);
      }

      const record = await env.DB.prepare(
        "SELECT password_hash,password_salt FROM users WHERE id=?"
      ).bind(user.id).first();

      const oldHash = await hashPassword(oldPassword, record.password_salt);

      if (!safeEqual(oldHash, record.password_hash)) {
        return json({ error: "Current password is incorrect" }, 400, origin);
      }

      const salt = b64(crypto.getRandomValues(new Uint8Array(16)));
      const hash = await hashPassword(newPassword, salt);

      await env.DB.prepare(
        "UPDATE users SET password_hash=?,password_salt=? WHERE id=?"
      ).bind(hash, salt, user.id).run();

      return json({ ok: true }, 200, origin);
    }

    // PUBLIC CATEGORIES
    if (path === "/api/categories" && method === "GET") {
      const result = await env.DB.prepare(`
        SELECT id,name_en,name_bn,slug
        FROM categories
        ORDER BY name_en
      `).all();

      return json({ categories: result.results }, 200, origin);
    }

    
    // PUBLIC PRODUCTS + FILTERS
    if (path === "/api/products" && method === "GET") {
      const q = (url.searchParams.get("q") || "").trim();
      const category = url.searchParams.get("category") || "";
      const gender = url.searchParams.get("gender") || "";
      const brand = url.searchParams.get("brand") || "";
      const color = url.searchParams.get("color") || "";
      const size = url.searchParams.get("size") || "";
      const minPrice = Number(url.searchParams.get("min_price") || 0);
      const maxPrice = Number(url.searchParams.get("max_price") || 999999999);
      const sale = url.searchParams.get("sale") === "1";
      const stock = url.searchParams.get("stock") === "1";
      const sort = url.searchParams.get("sort") || "newest";

      let sql = `
        SELECT p.*, c.name_en AS category_name_en,
               c.name_bn AS category_name_bn
        FROM products p
        LEFT JOIN categories c ON c.id=p.category_id
        WHERE p.status='published' AND p.active=1
          AND p.stock >= ?
          AND p.price >= ? AND p.price <= ?
      `;

      const values = [stock ? 1 : 0, minPrice, maxPrice];

      if (q) {
        sql += " AND (p.name_en LIKE ? OR p.name_bn LIKE ? OR p.brand LIKE ?)";
        values.push(`%${q}%`, `%${q}%`, `%${q}%`);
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
        sql += " AND p.compare_price > p.price";
      }

      if (color) {
        sql += `
          AND (
            EXISTS (
              SELECT 1 FROM product_variants v
              WHERE v.product_id=p.id
                AND v.color=?
                AND v.is_active=1
                AND v.stock>0
            )
            OR (
              NOT EXISTS (
                SELECT 1 FROM product_variants v
                WHERE v.product_id=p.id
              )
              AND p.colors_json LIKE ?
            )
          )
        `;
        values.push(color, `%${color}%`);
      }

      if (size) {
        sql += `
          AND (
            EXISTS (
              SELECT 1 FROM product_variants v
              WHERE v.product_id=p.id
                AND v.size=?
                AND v.is_active=1
                AND v.stock>0
            )
            OR (
              NOT EXISTS (
                SELECT 1 FROM product_variants v
                WHERE v.product_id=p.id
              )
              AND p.sizes_json LIKE ?
            )
          )
        `;
        values.push(size, `%${size}%`);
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

      const result = await env.DB.prepare(sql).bind(...values).all();

      const products = await Promise.all(
        result.results.map(async (row) => {
          const product = productOutput(row);

          const variantResult = await env.DB.prepare(`
            SELECT id,sku,size,color,stock,price,is_active
            FROM product_variants
            WHERE product_id=? AND is_active=1
            ORDER BY size,color
          `).bind(row.id).all();

          const variants = variantResult.results || [];

          return {
            ...product,
            sku: row.sku || "",
            variants,
            variant_count: variants.length,
            variant_stock: variants.reduce(
              (sum, item) => sum + item.stock,
              0
            )
          };
        })
      );

      return json({
        products
      }, 200, origin);
    }


    // PRODUCT DETAILS
    const productDetailMatch = path.match(/^\/api\/products\/([^/]+)$/);

    if (productDetailMatch && method === "GET") {
      const product = await env.DB.prepare(`
        SELECT p.*,c.name_en AS category_name_en,
               c.name_bn AS category_name_bn
        FROM products p
        LEFT JOIN categories c ON c.id=p.category_id
        WHERE p.id=? AND p.status='published' AND p.active=1
      `).bind(productDetailMatch[1]).first();

      if (!product) return json({ error: "Product not found" }, 404, origin);

      return json({ product: productOutput(product) }, 200, origin);
    }

    // CUSTOMER ADDRESSES
    if (path === "/api/addresses" && method === "GET") {
      const user = await requireUser(request, env);
      if (!user) return json({ error: "Unauthorized" }, 401, origin);

      const result = await env.DB.prepare(
        "SELECT * FROM customer_addresses WHERE user_id=? ORDER BY is_default DESC,created_at DESC"
      ).bind(user.id).all();

      return json({ addresses: result.results }, 200, origin);
    }

    if (path === "/api/addresses" && method === "POST") {
      const user = await requireUser(request, env);
      if (!user) return json({ error: "Unauthorized" }, 401, origin);

      const data = await body(request);
      const id = randomId();

      if (!data.customer_name || !data.phone || !data.address) {
        return json({ error: "Name, phone and address required" }, 400, origin);
      }

      await env.DB.prepare(`
        INSERT INTO customer_addresses
        (id,user_id,label,customer_name,phone,district,address,is_default,created_at)
        VALUES(?,?,?,?,?,?,?,?,?)
      `).bind(
        id, user.id,
        data.label || "Home",
        String(data.customer_name),
        String(data.phone),
        String(data.district || ""),
        String(data.address),
        data.is_default ? 1 : 0,
        now()
      ).run();

      return json({ ok: true, id }, 201, origin);
    }

    const addressMatch = path.match(/^\/api\/addresses\/([^/]+)$/);

    if (addressMatch && method === "PATCH") {
      const user = await requireUser(request, env);
      if (!user) return json({ error: "Unauthorized" }, 401, origin);

      const data = await body(request);
      const id = addressMatch[1];

      const result = await env.DB.prepare(`
        UPDATE customer_addresses
        SET label=?,customer_name=?,phone=?,district=?,address=?,is_default=?
        WHERE id=? AND user_id=?
      `).bind(
        data.label || "Home",
        data.customer_name || "",
        data.phone || "",
        data.district || "",
        data.address || "",
        data.is_default ? 1 : 0,
        id,
        user.id
      ).run();

      return json({ ok: true, changes: result.meta.changes }, 200, origin);
    }

    if (addressMatch && method === "DELETE") {
      const user = await requireUser(request, env);
      if (!user) return json({ error: "Unauthorized" }, 401, origin);

      await env.DB.prepare(
        "DELETE FROM customer_addresses WHERE id=? AND user_id=?"
      ).bind(addressMatch[1], user.id).run();

      return json({ ok: true }, 200, origin);
    }

    // WISHLIST
    if (path === "/api/wishlist" && method === "GET") {
      const user = await requireUser(request, env);
      if (!user) return json({ error: "Unauthorized" }, 401, origin);

      const result = await env.DB.prepare(`
        SELECT p.* FROM wishlist w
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
      if (!user) return json({ error: "Unauthorized" }, 401, origin);

      const data = await body(request);
      if (!data.product_id) {
        return json({ error: "Product ID required" }, 400, origin);
      }

      await env.DB.prepare(
        "INSERT OR IGNORE INTO wishlist(user_id,product_id) VALUES(?,?)"
      ).bind(user.id, data.product_id).run();

      return json({ ok: true }, 201, origin);
    }

    const wishlistMatch = path.match(/^\/api\/wishlist\/([^/]+)$/);

    if (wishlistMatch && method === "DELETE") {
      const user = await requireUser(request, env);
      if (!user) return json({ error: "Unauthorized" }, 401, origin);

      await env.DB.prepare(
        "DELETE FROM wishlist WHERE user_id=? AND product_id=?"
      ).bind(user.id, wishlistMatch[1]).run();

      return json({ ok: true }, 200, origin);
    }

    
    // CREATE ORDER
    if (path === "/api/orders" && method === "POST") {
      const user = await requireUser(request, env);
      if (!user) {
        return json({ error: "Unauthorized" }, 401, origin);
      }

      const data = await body(request);
      const items = Array.isArray(data.items) ? data.items : [];

      if (!items.length) {
        return json({ error: "Cart is empty" }, 400, origin);
      }

      const customerName = String(data.customer_name || user.name).trim();
      const phone = String(data.phone || user.phone || "").trim();
      const address = String(data.address || "").trim();
      const district = String(data.district || "").trim();
      const payment = String(data.payment_method || "cod").toLowerCase();

      if (!customerName || !phone || !address) {
        return json({
          error: "Delivery name, phone and address required"
        }, 400, origin);
      }

      if (!["cod", "bkash", "nagad"].includes(payment)) {
        return json({ error: "Invalid payment method" }, 400, origin);
      }

      let subtotal = 0;
      const itemMap = new Map();

      for (const item of items) {
        const quantity = Number(item.quantity);

        if (
          !Number.isInteger(quantity) ||
          quantity < 1 ||
          quantity > 20
        ) {
          return json({ error: "Invalid product quantity" }, 400, origin);
        }

        const productId = String(item.product_id || "");

        if (!productId) {
          return json({ error: "Invalid product" }, 400, origin);
        }

        const product = await env.DB.prepare(`
          SELECT id,sku,name_en,name_bn,price,stock,
                 sizes_json,colors_json,status,active
          FROM products
          WHERE id=?
        `).bind(productId).first();

        if (
          !product ||
          product.status !== "published" ||
          !product.active
        ) {
          return json({
            error: "Product unavailable",
            product_id: productId
          }, 400, origin);
        }

        const variantRows = await env.DB.prepare(`
          SELECT id,sku,size,color,stock,price,is_active
          FROM product_variants
          WHERE product_id=?
          ORDER BY size,color
        `).bind(productId).all();

        const allVariants = variantRows.results || [];
        const hasVariants = allVariants.length > 0;

        let variant = null;
        let unitPrice = Number(product.price);

        const size = String(item.selected_size || "").trim();
        const color = String(item.selected_color || "").trim();

        if (hasVariants) {
          if (!size || !color) {
            return json({
              error: "Please select size and color",
              product_id: productId
            }, 400, origin);
          }

          variant = allVariants.find(v =>
            v.size.toLowerCase() === size.toLowerCase() &&
            v.color.toLowerCase() === color.toLowerCase() &&
            v.is_active === 1
          );

          if (!variant) {
            return json({
              error: "Selected size and color are unavailable",
              product_id: productId
            }, 400, origin);
          }

          if (variant.stock < quantity) {
            return json({
              error: "Insufficient stock for selected size and color",
              product_id: productId,
              selected_size: size,
              selected_color: color,
              available_stock: variant.stock
            }, 400, origin);
          }

          if (variant.price !== null && variant.price !== undefined) {
            unitPrice = Number(variant.price);
          }
        } else {
          const sizes = parseJSON(product.sizes_json);
          const colors = parseJSON(product.colors_json);

          if (sizes.length && !sizes.includes(size)) {
            return json({ error: "Please select a valid size" }, 400, origin);
          }

          if (colors.length && !colors.includes(color)) {
            return json({ error: "Please select a valid color" }, 400, origin);
          }

          if (product.stock < quantity) {
            return json({
              error: "Product unavailable or insufficient stock",
              product_id: productId
            }, 400, origin);
          }
        }

        if (!Number.isFinite(unitPrice) || unitPrice < 0) {
          return json({ error: "Invalid product price" }, 400, origin);
        }

        const key = variant
          ? `${productId}:${variant.id}`
          : `${productId}:standard`;

        const existingItem = itemMap.get(key);

        if (existingItem) {
          existingItem.quantity += quantity;
        } else {
          itemMap.set(key, {
            product,
            variant,
            quantity,
            size,
            color,
            unitPrice
          });
        }
      }

      const cleanItems = [...itemMap.values()];

      for (const item of cleanItems) {
        if (item.quantity > 20) {
          return json({
            error: "Maximum quantity is 20 per product variant"
          }, 400, origin);
        }

        const availableStock = item.variant
          ? item.variant.stock
          : item.product.stock;

        if (availableStock < item.quantity) {
          return json({
            error: "Insufficient stock",
            product_id: item.product.id
          }, 400, origin);
        }

        subtotal += item.unitPrice * item.quantity;
      }

      const deliveryFee = Number(data.delivery_fee || 0);

      if (!Number.isFinite(deliveryFee) || deliveryFee < 0) {
        return json({ error: "Invalid delivery fee" }, 400, origin);
      }

      const total = subtotal + deliveryFee;
      const orderId = randomId();
      const orderCode = "NR-" + Date.now().toString().slice(-9);

      const statements = [];

      statements.push(
        env.DB.prepare(`
          INSERT INTO orders
          (id,user_id,order_code,customer_name,phone,address,district,
           payment_method,subtotal,delivery_fee,total,status,created_at)
          VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)
        `).bind(
          orderId,
          user.id,
          orderCode,
          customerName,
          phone,
          address,
          district,
          payment,
          subtotal,
          deliveryFee,
          total,
          "new",
          now()
        )
      );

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
            item.variant ? item.variant.id : null,
            item.variant
              ? item.variant.sku
              : (item.product.sku || null)
          )
        );

        if (item.variant) {
          statements.push(
            env.DB.prepare(`
              UPDATE product_variants
              SET stock=stock-?,updated_at=?
              WHERE id=? AND product_id=? AND is_active=1 AND stock>=?
            `).bind(
              item.quantity,
              now(),
              item.variant.id,
              item.product.id,
              item.quantity
            )
          );

          statements.push(
            env.DB.prepare(`
              UPDATE products
              SET stock=stock-?
              WHERE id=? AND stock>=?
            `).bind(
              item.quantity,
              item.product.id,
              item.quantity
            )
          );
        } else {
          statements.push(
            env.DB.prepare(`
              UPDATE products
              SET stock=stock-?
              WHERE id=? AND stock>=?
            `).bind(
              item.quantity,
              item.product.id,
              item.quantity
            )
          );
        }
      }

      await env.DB.batch(statements);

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

      return json({
        ok: true,
        order_id: orderId,
        order_code: orderCode,
        subtotal,
        delivery_fee: deliveryFee,
        total
      }, 201, origin);
    }


    // CUSTOMER ORDER HISTORY
    if (path === "/api/my-orders" && method === "GET") {
      const user = await requireUser(request, env);
      if (!user) return json({ error: "Unauthorized" }, 401, origin);

      const result = await env.DB.prepare(`
        SELECT * FROM orders WHERE user_id=?
        ORDER BY created_at DESC
      `).bind(user.id).all();

      const orders = [];

      for (const order of result.results) {
        const items = await env.DB.prepare(
          "SELECT * FROM order_items WHERE order_id=?"
        ).bind(order.id).all();

        const history = await env.DB.prepare(
          "SELECT * FROM order_status_history WHERE order_id=? ORDER BY created_at"
        ).bind(order.id).all();

        const cancellations = await env.DB.prepare(
          "SELECT * FROM cancellation_requests WHERE order_id=? ORDER BY created_at DESC"
        ).bind(order.id).all();

        orders.push({
          ...order,
          items: items.results,
          history: history.results,
          cancellation_requests: cancellations.results
        });
      }

      return json({ orders }, 200, origin);
    }

    // CUSTOMER CANCEL REQUEST
    const cancelRequestMatch =
      path.match(/^\/api\/my-orders\/([^/]+)\/cancellation-request$/);

    if (cancelRequestMatch && method === "POST") {
      const user = await requireUser(request, env);
      if (!user) return json({ error: "Unauthorized" }, 401, origin);

      const orderId = cancelRequestMatch[1];
      const data = await body(request);

      const order = await env.DB.prepare(
        "SELECT * FROM orders WHERE id=? AND user_id=?"
      ).bind(orderId, user.id).first();

      if (!order) return json({ error: "Order not found" }, 404, origin);

      if (["shipped", "delivered", "cancelled"].includes(order.status)) {
        return json({ error: "This order cannot be cancelled now" }, 400, origin);
      }

      const existing = await env.DB.prepare(
        "SELECT id FROM cancellation_requests WHERE order_id=? AND status='pending'"
      ).bind(orderId).first();

      if (existing) {
        return json({ error: "Cancellation request already pending" }, 409, origin);
      }

      const reason = String(data.reason || "").trim();
      if (!reason) return json({ error: "Cancellation reason required" }, 400, origin);

      const requestId = randomId();

      await env.DB.prepare(`
        INSERT INTO cancellation_requests
        (id,order_id,user_id,reason,other_reason,status,created_at)
        VALUES(?,?,?,?,?,?,?)
      `).bind(
        requestId,
        orderId,
        user.id,
        reason,
        String(data.other_reason || ""),
        "pending",
        now()
      ).run();

      await env.DB.prepare(`
        UPDATE orders
        SET cancellation_request_status='pending',
            cancellation_request_reason=?,
            cancellation_request_other=?,
            cancellation_requested_at=?
        WHERE id=? AND user_id=?
      `).bind(
        reason,
        String(data.other_reason || ""),
        now(),
        orderId,
        user.id
      ).run();

      await notifyAdmin(
        env,
        "cancellation",
        "Cancellation Request",
        `Customer requested cancellation for ${order.order_code}`,
        orderId
      );

      return json({ ok: true, request_id: requestId }, 201, origin);
    }

    // ADMIN SUMMARY
    if (path === "/api/admin/summary" && method === "GET") {
      const admin = await requireAdmin(request, env);
      if (!admin) return json({ error: "Admin access required" }, 403, origin);

      const [products, customers, orders, revenue, newOrders, cancellations] =
        await Promise.all([
          env.DB.prepare("SELECT COUNT(*) AS total FROM products").first(),
          env.DB.prepare("SELECT COUNT(*) AS total FROM users WHERE role='customer'").first(),
          env.DB.prepare("SELECT COUNT(*) AS total FROM orders").first(),
          env.DB.prepare("SELECT COALESCE(SUM(total),0) AS total FROM orders WHERE status!='cancelled'").first(),
          env.DB.prepare("SELECT COUNT(*) AS total FROM orders WHERE status='new'").first(),
          env.DB.prepare("SELECT COUNT(*) AS total FROM cancellation_requests WHERE status='pending'").first()
        ]);

      return json({
        products: products.total,
        customers: customers.total,
        orders: orders.total,
        revenue: revenue.total,
        new_orders: newOrders.total,
        pending_cancellations: cancellations.total
      }, 200, origin);
    }

    
    // ADMIN PRODUCTS LIST
    if (path === "/api/admin/products" && method === "GET") {
      const admin = await requireAdmin(request, env);
      if (!admin) {
        return json({ error: "Admin access required" }, 403, origin);
      }

      const result = await env.DB.prepare(`
        SELECT p.*,c.name_en AS category_name_en,
               c.name_bn AS category_name_bn
        FROM products p
        LEFT JOIN categories c ON c.id=p.category_id
        ORDER BY p.created_at DESC
      `).all();

      const products = await Promise.all(
        result.results.map(async (row) => {
          const product = productOutput(row);

          const variants = await getProductVariants(
            env,
            row.id
          );

          return {
            ...product,
            sku: row.sku || "",
            variants,
            variant_count: variants.length,
            variant_stock: variants
              .filter(item => item.is_active === 1)
              .reduce((sum, item) => sum + item.stock, 0)
          };
        })
      );

      return json({
        products
      }, 200, origin);
    }


    
    // ADMIN CREATE PRODUCT
    if (path === "/api/admin/products" && method === "POST") {
      const admin = await requireAdmin(request, env);
      if (!admin) {
        return json({ error: "Admin access required" }, 403, origin);
      }

      const data = await body(request);

      const name = String(data.name_en || "").trim();
      const price = Number(data.price);
      const sku = String(data.sku || "").trim().toUpperCase();

      if (!name || !Number.isFinite(price) || price < 0) {
        return json({
          error: "Product name and valid price required"
        }, 400, origin);
      }

      if (sku) {
        const duplicate = await env.DB.prepare(
          "SELECT id FROM products WHERE sku=?"
        ).bind(sku).first();

        if (duplicate) {
          return json({ error: "Product SKU already exists" }, 409, origin);
        }
      }

      const hasVariants = Array.isArray(data.variants) &&
        data.variants.length > 0;

      let variants = [];

      if (hasVariants) {
        try {
          variants = normalizeVariants(data.variants);
        } catch (error) {
          return json({ error: error.message }, 400, origin);
        }
      }

      const status = ["draft", "published", "archived"].includes(data.status)
        ? data.status
        : "draft";

      const id = randomId();

      const totalStock = hasVariants
        ? variants.reduce((sum, item) => sum + item.stock, 0)
        : Math.max(0, Math.floor(Number(data.stock || 0)));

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
        Number(data.compare_price || 0),
        String(data.image_url || ""),
        JSON.stringify(Array.isArray(data.images) ? data.images : []),
        totalStock,
        status === "published" ? 1 : 0,
        JSON.stringify(
          hasVariants
            ? [...new Set(variants.map(item => item.size))]
            : (Array.isArray(data.sizes) ? data.sizes : [])
        ),
        JSON.stringify(
          hasVariants
            ? [...new Set(variants.map(item => item.color))]
            : (Array.isArray(data.colors) ? data.colors : [])
        ),
        String(data.brand || "NOORAA"),
        String(data.gender || "Unisex"),
        status,
        data.is_featured ? 1 : 0,
        now()
      ).run();

      let variantCount = 0;

      if (hasVariants) {
        const saved = await saveProductVariants(
          env,
          id,
          variants,
          sku
        );

        variantCount = saved.count;
      }

      return json({
        ok: true,
        id,
        sku,
        stock: totalStock,
        variant_count: variantCount
      }, 201, origin);
    }


    
    // ADMIN UPDATE PRODUCT
    const adminProductMatch =
      path.match(/^\/api\/admin\/products\/([^/]+)$/);

    if (adminProductMatch && method === "PATCH") {
      const admin = await requireAdmin(request, env);
      if (!admin) {
        return json({ error: "Admin access required" }, 403, origin);
      }

      const id = adminProductMatch[1];
      const data = await body(request);

      const existing = await env.DB.prepare(
        "SELECT * FROM products WHERE id=?"
      ).bind(id).first();

      if (!existing) {
        return json({ error: "Product not found" }, 404, origin);
      }

      const status = ["draft", "published", "archived"].includes(data.status)
        ? data.status
        : existing.status;

      const sku = data.sku === undefined
        ? (existing.sku || "")
        : String(data.sku || "").trim().toUpperCase();

      if (sku) {
        const duplicate = await env.DB.prepare(
          "SELECT id FROM products WHERE sku=? AND id!=?"
        ).bind(sku, id).first();

        if (duplicate) {
          return json({ error: "Product SKU already exists" }, 409, origin);
        }
      }

      const currentVariants = await getProductVariants(env, id);

      const variantsProvided = Array.isArray(data.variants);
      let variants = currentVariants;

      if (variantsProvided) {
        try {
          variants = normalizeVariants(data.variants, currentVariants);
        } catch (error) {
          return json({ error: error.message }, 400, origin);
        }
      }

      const hasVariants = variants.length > 0;

      const totalStock = hasVariants
        ? variants.reduce((sum, item) => sum + item.stock, 0)
        : Math.max(
            0,
            Math.floor(
              Number(data.stock ?? existing.stock)
            )
          );

      const sizes = hasVariants
        ? [...new Set(variants.map(item => item.size))]
        : (data.sizes ?? parseJSON(existing.sizes_json));

      const colors = hasVariants
        ? [...new Set(variants.map(item => item.color))]
        : (data.colors ?? parseJSON(existing.colors_json));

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
        data.image_url ?? existing.image_url,
        JSON.stringify(data.images ?? parseJSON(existing.images_json)),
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

      if (variantsProvided) {
        await saveProductVariants(env, id, variants, sku);
      }

      return json({
        ok: true,
        id,
        sku,
        stock: totalStock,
        variant_count: hasVariants ? variants.length : 0
      }, 200, origin);
    }


    // ADMIN DELETE PRODUCT (SOFT DELETE)
    if (adminProductMatch && method === "DELETE") {
      const admin = await requireAdmin(request, env);
      if (!admin) return json({ error: "Admin access required" }, 403, origin);

      await env.DB.prepare(
        "UPDATE products SET status='archived',active=0 WHERE id=?"
      ).bind(adminProductMatch[1]).run();

      return json({ ok: true }, 200, origin);
    }

    // ADMIN CATEGORY MANAGEMENT
    if (path === "/api/admin/categories" && method === "GET") {
      const admin = await requireAdmin(request, env);
      if (!admin) return json({ error: "Admin access required" }, 403, origin);

      const result = await env.DB.prepare(
        "SELECT * FROM categories ORDER BY name_en"
      ).all();

      return json({ categories: result.results }, 200, origin);
    }

    if (path === "/api/admin/categories" && method === "POST") {
      const admin = await requireAdmin(request, env);
      if (!admin) return json({ error: "Admin access required" }, 403, origin);

      const data = await body(request);
      const name = String(data.name_en || "").trim();

      if (!name) return json({ error: "Category name required" }, 400, origin);

      const id = randomId();
      const slug = slugify(data.slug || name);

      await env.DB.prepare(`
        INSERT INTO categories(id,name_en,name_bn,slug)
        VALUES(?,?,?,?)
      `).bind(
        id, name, String(data.name_bn || ""), slug
      ).run();

      return json({ ok: true, id }, 201, origin);
    }

    // ADMIN CUSTOMERS
    if (path === "/api/admin/customers" && method === "GET") {
      const admin = await requireAdmin(request, env);
      if (!admin) return json({ error: "Admin access required" }, 403, origin);

      const result = await env.DB.prepare(`
        SELECT id,name,email,phone,created_at
        FROM users WHERE role='customer'
        ORDER BY created_at DESC
      `).all();

      return json({ customers: result.results }, 200, origin);
    }

    // ADMIN ORDERS
    if (path === "/api/admin/orders" && method === "GET") {
      const admin = await requireAdmin(request, env);
      if (!admin) return json({ error: "Admin access required" }, 403, origin);

      const result = await env.DB.prepare(`
        SELECT o.*,u.email AS customer_email
        FROM orders o
        LEFT JOIN users u ON u.id=o.user_id
        ORDER BY o.created_at DESC
      `).all();

      const orders = [];

      for (const order of result.results) {
        const items = await env.DB.prepare(
          "SELECT * FROM order_items WHERE order_id=?"
        ).bind(order.id).all();

        const history = await env.DB.prepare(
          "SELECT * FROM order_status_history WHERE order_id=? ORDER BY created_at"
        ).bind(order.id).all();

        orders.push({
          ...order,
          items: items.results,
          history: history.results
        });
      }

      return json({ orders }, 200, origin);
    }

    // ADMIN UPDATE ORDER STATUS
    const adminOrderMatch = path.match(/^\/api\/admin\/orders\/([^/]+)$/);

    if (adminOrderMatch && method === "PATCH") {
      const admin = await requireAdmin(request, env);
      if (!admin) return json({ error: "Admin access required" }, 403, origin);

      const data = await body(request);
      const status = String(data.status || "");

      const allowed = [
        "accepted",
        "processing",
        "shipped",
        "delivered"
      ];

      if (!allowed.includes(status)) {
        return json({ error: "Invalid order status" }, 400, origin);
      }

      const order = await env.DB.prepare(
        "SELECT * FROM orders WHERE id=?"
      ).bind(adminOrderMatch[1]).first();

      if (!order) return json({ error: "Order not found" }, 404, origin);

      if (order.status === "cancelled") {
        return json({ error: "Cancelled order cannot be updated" }, 400, origin);
      }

      await env.DB.prepare(
        "UPDATE orders SET status=? WHERE id=?"
      ).bind(status, order.id).run();

      await addHistory(
        env,
        order.id,
        order.status,
        status,
        admin.id,
        "admin",
        String(data.note || "")
      );

      return json({ ok: true, status }, 200, origin);
    }

    // ADMIN CANCELLATION REQUEST LIST
    if (path === "/api/admin/cancellation-requests" && method === "GET") {
      const admin = await requireAdmin(request, env);
      if (!admin) return json({ error: "Admin access required" }, 403, origin);

      const result = await env.DB.prepare(`
        SELECT cr.*,o.order_code,o.total,o.status AS order_status,
               o.customer_name,o.phone,o.address,
               u.email AS customer_email
        FROM cancellation_requests cr
        JOIN orders o ON o.id=cr.order_id
        LEFT JOIN users u ON u.id=cr.user_id
        ORDER BY cr.created_at DESC
      `).all();

      return json({ requests: result.results }, 200, origin);
    }

    // ADMIN REVIEW CANCELLATION
    
    const adminCancelMatch =
      path.match(/^\/api\/admin\/cancellation-requests\/([^/]+)$/);

    if (adminCancelMatch && method === "PATCH") {
      const admin = await requireAdmin(request, env);
      if (!admin) {
        return json({ error: "Admin access required" }, 403, origin);
      }

      const data = await body(request);
      const decision = String(data.decision || "");

      if (!["approve", "reject"].includes(decision)) {
        return json({
          error: "Decision must be approve or reject"
        }, 400, origin);
      }

      const cancellation = await env.DB.prepare(
        "SELECT * FROM cancellation_requests WHERE id=?"
      ).bind(adminCancelMatch[1]).first();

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

      const order = await env.DB.prepare(
        "SELECT * FROM orders WHERE id=?"
      ).bind(cancellation.order_id).first();

      if (!order) {
        return json({ error: "Order not found" }, 404, origin);
      }

      const reviewedAt = now();
      const note = String(data.admin_note || "");

      if (decision === "approve") {
        const items = await env.DB.prepare(`
          SELECT product_id,quantity,variant_id
          FROM order_items
          WHERE order_id=?
        `).bind(order.id).all();

        const statements = [];

        for (const item of items.results || []) {
          if (!item.product_id) continue;

          if (item.variant_id) {
            statements.push(
              env.DB.prepare(`
                UPDATE product_variants
                SET stock=stock+?,updated_at=?
                WHERE id=? AND product_id=?
              `).bind(
                item.quantity,
                reviewedAt,
                item.variant_id,
                item.product_id
              )
            );
          }

          statements.push(
            env.DB.prepare(`
              UPDATE products
              SET stock=stock+?
              WHERE id=?
            `).bind(
              item.quantity,
              item.product_id
            )
          );
        }

        statements.push(
          env.DB.prepare(`
            UPDATE cancellation_requests
            SET status='approved',admin_note=?,reviewed_at=?
            WHERE id=? AND status='pending'
          `).bind(note, reviewedAt, cancellation.id)
        );

        statements.push(
          env.DB.prepare(`
            UPDATE orders SET
              status='cancelled',
              cancellation_request_status='approved',
              cancellation_reviewed_at=?,
              cancellation_reason=?
            WHERE id=?
          `).bind(
            reviewedAt,
            cancellation.reason,
            order.id
          )
        );

        await env.DB.batch(statements);

        await addHistory(
          env,
          order.id,
          order.status,
          "cancelled",
          admin.id,
          "admin",
          note || "Cancellation approved"
        );
      } else {
        const result = await env.DB.prepare(`
          UPDATE cancellation_requests
          SET status='rejected',admin_note=?,reviewed_at=?
          WHERE id=? AND status='pending'
        `).bind(
          note,
          reviewedAt,
          cancellation.id
        ).run();

        if (!result.meta.changes) {
          return json({
            error: "This request has already been reviewed"
          }, 409, origin);
        }

        await env.DB.prepare(`
          UPDATE orders SET
            cancellation_request_status='rejected',
            cancellation_reviewed_at=?
          WHERE id=?
        `).bind(reviewedAt, order.id).run();
      }

      return json({
        ok: true,
        decision
      }, 200, origin);
    }

    // ADMIN NOTIFICATIONS
    if (path === "/api/admin/notifications" && method === "GET") {
      const admin = await requireAdmin(request, env);
      if (!admin) return json({ error: "Admin access required" }, 403, origin);

      const result = await env.DB.prepare(
        "SELECT * FROM admin_notifications ORDER BY created_at DESC LIMIT 100"
      ).all();

      return json({ notifications: result.results }, 200, origin);
    }

    if (path === "/api/admin/notifications/read-all" && method === "PATCH") {
      const admin = await requireAdmin(request, env);
      if (!admin) return json({ error: "Admin access required" }, 403, origin);

      await env.DB.prepare(
        "UPDATE admin_notifications SET is_read=1"
      ).run();

      return json({ ok: true }, 200, origin);
    }

    // COUPONS
    if (path === "/api/coupons/check" && method === "POST") {
      const data = await body(request);
      const code = String(data.code || "").trim().toUpperCase();

      const coupon = await env.DB.prepare(`
        SELECT * FROM coupons
        WHERE UPPER(code)=? AND active=1
          AND (expires_at IS NULL OR expires_at='' OR expires_at>?)
      `).bind(code, now()).first();

      if (!coupon) {
        return json({ valid: false, error: "Invalid or expired coupon" }, 404, origin);
      }

      return json({
        valid: true,
        code: coupon.code,
        discount_percent: coupon.discount_percent
      }, 200, origin);
    }

    if (path === "/api/admin/coupons" && method === "GET") {
      const admin = await requireAdmin(request, env);
      if (!admin) return json({ error: "Admin access required" }, 403, origin);

      const result = await env.DB.prepare(
        "SELECT * FROM coupons ORDER BY code"
      ).all();

      return json({ coupons: result.results }, 200, origin);
    }

    if (path === "/api/admin/coupons" && method === "POST") {
      const admin = await requireAdmin(request, env);
      if (!admin) return json({ error: "Admin access required" }, 403, origin);

      const data = await body(request);
      const code = String(data.code || "").trim().toUpperCase();
      const discount = Number(data.discount_percent);

      if (!code || !Number.isFinite(discount) || discount < 1 || discount > 100) {
        return json({ error: "Valid code and discount from 1 to 100 required" }, 400, origin);
      }

      await env.DB.prepare(`
        INSERT INTO coupons(id,code,discount_percent,active,expires_at)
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

    // CUSTOMER REVIEWS
    if (path === "/api/reviews" && method === "GET") {
      const productId = url.searchParams.get("product_id");

      if (!productId) {
        return json({ error: "Product ID required" }, 400, origin);
      }

      const result = await env.DB.prepare(`
        SELECT r.id,r.product_id,r.rating,r.comment,r.created_at,
               u.name AS customer_name
        FROM reviews r
        JOIN users u ON u.id=r.user_id
        WHERE r.product_id=? AND r.status='approved'
        ORDER BY r.created_at DESC
      `).bind(productId).all();

      return json({ reviews: result.results }, 200, origin);
    }

    if (path === "/api/reviews" && method === "POST") {
      const user = await requireUser(request, env);
      if (!user) return json({ error: "Unauthorized" }, 401, origin);

      const data = await body(request);
      const rating = Number(data.rating);

      if (!data.product_id || !Number.isInteger(rating) ||
          rating < 1 || rating > 5) {
        return json({ error: "Product and rating from 1 to 5 required" }, 400, origin);
      }

      const product = await env.DB.prepare(
        "SELECT id FROM products WHERE id=? AND status='published'"
      ).bind(data.product_id).first();

      if (!product) return json({ error: "Product not found" }, 404, origin);

      await env.DB.prepare(`
        INSERT INTO reviews
        (id,product_id,user_id,rating,comment,status,created_at)
        VALUES(?,?,?,?,?,'pending',?)
      `).bind(
        randomId(),
        data.product_id,
        user.id,
        rating,
        String(data.comment || ""),
        now()
      ).run();

      return json({ ok: true, message: "Review submitted for approval" }, 201, origin);
    }

    return json({ error: "API route not found", path }, 404, origin);

  
  } catch (error) {
    console.error("NOORAA REGISTER/API ERROR:", error);

    return json({
      error: "Server error",
      details: String(error?.stack || error)
    }, 500, origin);
  }
}

export default {
  async fetch(request, env) {
    return handle(request, env);
  }
};
