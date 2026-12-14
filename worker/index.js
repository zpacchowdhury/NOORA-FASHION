const json = (data, status = 200, headers = {}) =>
  new Response(JSON.stringify(data), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      ...headers
    }
  });

const enc = new TextEncoder();

const b64 = (buf) =>
  btoa(String.fromCharCode(...new Uint8Array(buf)))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");

const fromB64 = (s) => {
  const value = s.replace(/-/g, "+").replace(/_/g, "/");
  const padded = value + "=".repeat((4 - value.length % 4) % 4);
  return Uint8Array.from(atob(padded), c => c.charCodeAt(0));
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
      salt,
      iterations: 100000,
      hash: "SHA-256"
    },
    key,
    256
  );

  return b64(bits);
}

async function sign(payload, secret) {
  const header = b64(
    enc.encode(JSON.stringify({ alg: "HS256", typ: "JWT" }))
  );

  const body = b64(enc.encode(JSON.stringify(payload)));

  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );

  const signature = b64(
    await crypto.subtle.sign(
      "HMAC",
      key,
      enc.encode(`${header}.${body}`)
    )
  );

  return `${header}.${body}.${signature}`;
}

async function verify(token, secret) {
  try {
    const parts = token.split(".");
    if (parts.length !== 3) return null;

    const [header, payload, signature] = parts;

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
      fromB64(signature),
      enc.encode(`${header}.${payload}`)
    );

    if (!valid) return null;

    const data = JSON.parse(
      new TextDecoder().decode(fromB64(payload))
    );

    if (!data.exp || data.exp < Date.now() / 1000) return null;

    return data;
  } catch {
    return null;
  }
}

function cors(request, env) {
  const origin = request.headers.get("Origin") || "";
  const allowed = env.ALLOWED_ORIGIN || "";
  const valid = allowed === "*" || origin === allowed;

  return {
    "access-control-allow-origin": valid
      ? (allowed === "*" ? "*" : origin)
      : "null",
    "access-control-allow-methods": "GET,POST,PATCH,DELETE,OPTIONS",
    "access-control-allow-headers": "Content-Type,Authorization",
    "vary": "Origin"
  };
}

async function body(request) {
  try {
    return await request.json();
  } catch {
    return {};
  }
}

async function auth(request, env) {
  const token = (
    request.headers.get("Authorization") || ""
  ).replace(/^Bearer\s+/i, "");

  if (!token || !env.JWT_SECRET) return null;

  return verify(token, env.JWT_SECRET);
}

function slugCode() {
  return "NR" +
    Date.now().toString().slice(-8) +
    Math.floor(Math.random() * 90 + 10);
}

function validEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email || "");
}

function requireDB(env) {
  if (!env.DB) {
    throw new Error("D1 database binding DB is missing.");
  }
}

function validateProductImages(images) {
  if (!Array.isArray(images) || images.length < 2) {
    return {
      ok: false,
      error: "প্রতিটি পণ্যের জন্য কমপক্ষে ২টি ছবি দিন।"
    };
  }

  const cleaned = images.map(image =>
    typeof image === "string" ? image.trim() : ""
  );

  for (const image of cleaned) {
    try {
      const parsed = new URL(image);

      if (
        !["http:", "https:"].includes(parsed.protocol) ||
        !parsed.hostname
      ) {
        throw new Error("Invalid URL");
      }
    } catch {
      return {
        ok: false,
        error: "প্রতিটি ছবির সঠিক HTTP বা HTTPS URL দিন।"
      };
    }
  }

  return { ok: true, images: cleaned };
}

function validateProductOptions(values, label) {
  if (values == null) return { ok: true, values: [] };

  if (!Array.isArray(values)) {
    return { ok: false, error: `Invalid ${label} list.` };
  }

  const cleaned = values
    .map(v => String(v || "").trim())
    .filter(Boolean);

  if (cleaned.length > 30) {
    return {
      ok: false,
      error: `Maximum 30 ${label} options allowed.`
    };
  }

  const unique = [...new Set(cleaned.map(v => v.toLowerCase()))];

  if (unique.length !== cleaned.length) {
    return {
      ok: false,
      error: `Duplicate ${label} options are not allowed.`
    };
  }

  return { ok: true, values: cleaned };
}

function parseProductOptions(value) {
  try {
    const parsed = JSON.parse(value || "[]");
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function optionMatches(selected, options) {
  if (!options.length) return !selected;
  if (!selected) return false;

  return options.some(
    option =>
      String(option).toLowerCase() ===
      String(selected).toLowerCase()
  );
}

async function getUser(env, tokenUser) {
  if (!tokenUser?.sub) return null;

  return await env.DB.prepare(
    "SELECT id,name,email,phone,role FROM users WHERE id=?"
  ).bind(tokenUser.sub).first();
}

function customerOnly(user) {
  return user && user.role === "customer";
}export default {
  async fetch(request, env) {
    const headers = cors(request, env);

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers });
    }

    const url = new URL(request.url);
    const path = url.pathname;

    try {
      // HEALTH CHECK
      if (path === "/api/health" && request.method === "GET") {
        return json({
          ok: true,
          service: "NOORAA API"
        }, 200, headers);
      }

      // DATABASE CHECK
      if (path === "/api/db-check" && request.method === "GET") {
        requireDB(env);

        const result = await env.DB.prepare(
          "SELECT COUNT(*) AS total FROM users"
        ).first();

        return json({
          ok: true,
          database: "connected",
          users: result.total
        }, 200, headers);
      }

      // ADMIN SETUP
      if (path === "/api/setup-admin" && request.method === "POST") {
        const b = await body(request);

        if (!env.ADMIN_SETUP_KEY) {
          return json({
            error: "ADMIN_SETUP_KEY secret is missing."
          }, 500, headers);
        }

        if (b.setupKey !== env.ADMIN_SETUP_KEY) {
          return json({
            error: "Invalid setup key."
          }, 403, headers);
        }

        if (
          !b.name ||
          !validEmail(b.email) ||
          !b.password ||
          b.password.length < 12
        ) {
          return json({
            error: "Name, valid email and 12+ character password required."
          }, 400, headers);
        }

        requireDB(env);

        const count = await env.DB.prepare(
          "SELECT COUNT(*) AS n FROM users WHERE role='admin'"
        ).first();

        if (count && count.n > 0) {
          return json({
            error: "Admin already exists."
          }, 409, headers);
        }

        const salt = crypto.getRandomValues(new Uint8Array(16));
        const digest = await hashPassword(b.password, salt);

        await env.DB.prepare(
          `INSERT INTO users
           (name,email,password_hash,password_salt,role)
           VALUES(?,?,?,?, 'admin')`
        ).bind(
          b.name.trim(),
          b.email.trim().toLowerCase(),
          digest,
          b64(salt)
        ).run();

        return json({
          ok: true,
          message: "Admin created. Please sign in."
        }, 201, headers);
      }

      // REGISTER
      if (path === "/api/register" && request.method === "POST") {
        const b = await body(request);

        if (
          !b.name ||
          !validEmail(b.email) ||
          !b.password ||
          b.password.length < 8
        ) {
          return json({
            error: "নাম, সঠিক ইমেইল এবং কমপক্ষে ৮ অক্ষরের পাসওয়ার্ড দিন।"
          }, 400, headers);
        }

        requireDB(env);

        const salt = crypto.getRandomValues(new Uint8Array(16));
        const digest = await hashPassword(b.password, salt);

        try {
          await env.DB.prepare(
            `INSERT INTO users
             (name,email,phone,password_hash,password_salt)
             VALUES(?,?,?,?,?)`
          ).bind(
            b.name.trim(),
            b.email.trim().toLowerCase(),
            b.phone || "",
            digest,
            b64(salt)
          ).run();

          return json({
            ok: true,
            message: "Registration successful."
          }, 201, headers);

        } catch (e) {
          if (String(e.message || e).toLowerCase().includes("unique")) {
            return json({
              error: "এই ইমেইল দিয়ে অ্যাকাউন্ট আছে।"
            }, 409, headers);
          }

          throw e;
        }
      }

      // LOGIN
      if (path === "/api/login" && request.method === "POST") {
        const b = await body(request);

        if (!env.JWT_SECRET) {
          return json({
            error: "JWT_SECRET is missing."
          }, 500, headers);
        }

        requireDB(env);

        const user = await env.DB.prepare(
          `SELECT id,name,email,phone,password_hash,password_salt,role
           FROM users WHERE email=? COLLATE NOCASE`
        ).bind((b.email || "").trim()).first();

        if (!user) {
          return json({
            error: "ইমেইল বা পাসওয়ার্ড সঠিক নয়।"
          }, 401, headers);
        }

        const digest = await hashPassword(
          b.password || "",
          fromB64(user.password_salt)
        );

        if (digest !== user.password_hash) {
          return json({
            error: "ইমেইল বা পাসওয়ার্ড সঠিক নয়।"
          }, 401, headers);
        }

        const token = await sign({
          sub: user.id,
          exp: Math.floor(Date.now() / 1000) + 86400
        }, env.JWT_SECRET);

        return json({
          token,
          user: {
            id: user.id,
            name: user.name,
            email: user.email,
            phone: user.phone,
            role: user.role
          }
        }, 200, headers);
      }

      // PUBLIC CATEGORIES
      if (path === "/api/categories" && request.method === "GET") {
        requireDB(env);

        const result = await env.DB.prepare(
          "SELECT id,name_en,name_bn,slug FROM categories ORDER BY name_en"
        ).all();

        return json(result.results, 200, headers);
      }

      // PUBLIC PRODUCTS
      if (path === "/api/products" && request.method === "GET") {
        requireDB(env);

        const q = url.searchParams.get("q") || "";
        const cat = url.searchParams.get("category") || "";

        let sql = `
          SELECT p.*,
          c.name_en AS category_en,
          c.name_bn AS category_bn
          FROM products p
          LEFT JOIN categories c ON c.id=p.category_id
          WHERE p.active=1
        `;

        const args = [];

        if (q) {
          sql += " AND (p.name_en LIKE ? OR p.name_bn LIKE ?)";
          args.push(`%${q}%`, `%${q}%`);
        }

        if (cat) {
          sql += " AND c.slug=?";
          args.push(cat);
        }

        sql += " ORDER BY p.created_at DESC LIMIT 100";

        const result = await env.DB.prepare(sql).bind(...args).all();

        return json(result.results, 200, headers);
      }

      // AUTHENTICATION
      const tokenUser = await auth(request, env);
      let currentUser = null;

      if (tokenUser) {
        requireDB(env);
        currentUser = await getUser(env, tokenUser);
      }

      // CURRENT USER
      if (path === "/api/me" && request.method === "GET") {
        if (!currentUser) {
          return json({
            error: "Login required"
          }, 401, headers);
        }

        return json({
          user: currentUser
        }, 200, headers);
      }

      // UPDATE CUSTOMER PROFILE
      if (path === "/api/profile" && request.method === "PATCH") {
        if (!customerOnly(currentUser)) {
          return json({
            error: "Customer access required"
          }, 403, headers);
        }

        const b = await body(request);
        const name = String(b.name || "").trim();
        const phone = String(b.phone || "").trim();

        if (!name) {
          return json({
            error: "নাম লিখুন।"
          }, 400, headers);
        }

        await env.DB.prepare(
          "UPDATE users SET name=?, phone=? WHERE id=?"
        ).bind(name, phone, currentUser.id).run();

        const updated = await getUser(env, {
          sub: currentUser.id
        });

        return json({
          ok: true,
          user: updated
        }, 200, headers);
      }

      // CHANGE CUSTOMER PASSWORD
      if (path === "/api/password" && request.method === "PATCH") {
        if (!customerOnly(currentUser)) {
          return json({
            error: "Customer access required"
          }, 403, headers);
        }

        const b = await body(request);

        if (
          !b.currentPassword ||
          !b.newPassword ||
          b.newPassword.length < 8
        ) {
          return json({
            error: "বর্তমান Password এবং কমপক্ষে ৮ অক্ষরের নতুন Password দিন।"
          }, 400, headers);
        }

        const account = await env.DB.prepare(
          "SELECT password_hash,password_salt FROM users WHERE id=?"
        ).bind(currentUser.id).first();

        const oldDigest = await hashPassword(
          b.currentPassword,
          fromB64(account.password_salt)
        );

        if (oldDigest !== account.password_hash) {
          return json({
            error: "বর্তমান Password সঠিক নয়।"
          }, 401, headers);
        }

        const newSalt = crypto.getRandomValues(new Uint8Array(16));
        const newDigest = await hashPassword(b.newPassword, newSalt);

        await env.DB.prepare(
          "UPDATE users SET password_hash=?, password_salt=? WHERE id=?"
        ).bind(
          newDigest,
          b64(newSalt),
          currentUser.id
        ).run();

        return json({
          ok: true,
          message: "Password changed successfully."
        }, 200, headers);
          }      // CREATE ORDER WITH SIZE AND COLOR
      if (path === "/api/orders" && request.method === "POST") {
        if (!currentUser) {
          return json({
            error: "অর্ডার করতে আগে লগইন করুন।"
          }, 401, headers);
        }

        const b = await body(request);

        if (
          !b.customerName ||
          !b.phone ||
          !b.address ||
          !b.district ||
          !Array.isArray(b.items) ||
          !b.items.length
        ) {
          return json({
            error: "সব তথ্য পূরণ করুন।"
          }, 400, headers);
        }

        if (!["COD", "bKash", "Nagad"].includes(b.paymentMethod)) {
          return json({
            error: "Payment method invalid"
          }, 400, headers);
        }

        const requested = [];
        const productIds = new Set();

        for (const item of b.items) {
          const id = Number(item.productId);
          const qty = Number(item.quantity);
          const selectedSize = String(item.selectedSize || "").trim();
          const selectedColor = String(item.selectedColor || "").trim();

          if (
            !Number.isSafeInteger(id) ||
            id <= 0 ||
            !Number.isSafeInteger(qty) ||
            qty <= 0 ||
            qty > 20
          ) {
            return json({
              error: "Invalid cart quantity."
            }, 400, headers);
          }

          requested.push({
            id,
            qty,
            selectedSize,
            selectedColor
          });

          productIds.add(id);
        }

        const ids = [...productIds];
        const placeholders = ids.map(() => "?").join(",");

        const rows = await env.DB.prepare(
          `SELECT id,name_en,price,stock,sizes_json,colors_json
           FROM products
           WHERE active=1 AND id IN (${placeholders})`
        ).bind(...ids).all();

        const productMap = new Map(
          rows.results.map(p => [Number(p.id), p])
        );

        const variantMap = new Map();

        for (const item of requested) {
          const p = productMap.get(item.id);

          if (!p) {
            return json({
              error: "একটি পণ্য আর পাওয়া যাচ্ছে না।"
            }, 409, headers);
          }

          const sizes = parseProductOptions(p.sizes_json);
          const colors = parseProductOptions(p.colors_json);

          if (!optionMatches(item.selectedSize, sizes)) {
            return json({
              error: `পণ্য ${p.name_en}: সঠিক Size নির্বাচন করুন।`
            }, 400, headers);
          }

          if (!optionMatches(item.selectedColor, colors)) {
            return json({
              error: `পণ্য ${p.name_en}: সঠিক Color নির্বাচন করুন।`
            }, 400, headers);
          }

          const key = [
            item.id,
            item.selectedSize.toLowerCase(),
            item.selectedColor.toLowerCase()
          ].join("|");

          if (!variantMap.has(key)) {
            variantMap.set(key, {
              p,
              qty: 0,
              selectedSize: item.selectedSize,
              selectedColor: item.selectedColor
            });
          }

          variantMap.get(key).qty += item.qty;
        }

        const normalized = [...variantMap.values()];
        const productTotals = new Map();

        for (const item of normalized) {
          const id = Number(item.p.id);

          productTotals.set(
            id,
            (productTotals.get(id) || 0) + item.qty
          );
        }

        for (const [id, qty] of productTotals) {
          const p = productMap.get(id);

          if (!p || Number(p.stock) < qty) {
            return json({
              error: `পণ্য ${p?.name_en || ""}: পর্যাপ্ত Stock নেই।`
            }, 409, headers);
          }
        }

        let subtotal = 0;

        for (const item of normalized) {
          subtotal += Number(item.p.price) * item.qty;
        }

        const delivery = Number(env.DEFAULT_DELIVERY_FEE || 80);

        if (!Number.isFinite(delivery) || delivery < 0) {
          throw new Error("Invalid delivery fee.");
        }

        const total = subtotal + delivery;
        const code = slugCode();

        const result = await env.DB.prepare(
          `INSERT INTO orders
           (user_id,order_code,customer_name,phone,address,
            district,payment_method,subtotal,delivery_fee,total)
           VALUES(?,?,?,?,?,?,?,?,?,?)`
        ).bind(
          currentUser.id,
          code,
          String(b.customerName).trim(),
          String(b.phone).trim(),
          String(b.address).trim(),
          String(b.district).trim(),
          b.paymentMethod,
          subtotal,
          delivery,
          total
        ).run();

        const orderId = result.meta.last_row_id;
        const statements = [];

        for (const item of normalized) {
          statements.push(
            env.DB.prepare(
              `INSERT INTO order_items
               (order_id,product_id,product_name,unit_price,quantity,
                selected_size,selected_color)
               VALUES(?,?,?,?,?,?,?)`
            ).bind(
              orderId,
              item.p.id,
              item.p.name_en,
              item.p.price,
              item.qty,
              item.selectedSize,
              item.selectedColor
            )
          );
        }

        for (const [id, qty] of productTotals) {
          statements.push(
            env.DB.prepare(
              `UPDATE products
               SET stock=stock-?
               WHERE id=? AND active=1 AND stock>=?`
            ).bind(qty, id, qty)
          );
        }

        if (statements.length) {
          await env.DB.batch(statements);
        }

        return json({
          ok: true,
          orderCode: code,
          total
        }, 201, headers);
      }

      // CUSTOMER ORDER HISTORY
      if (path === "/api/my-orders" && request.method === "GET") {
        if (!customerOnly(currentUser)) {
          return json({
            error: "Customer access required"
          }, 403, headers);
        }

        const result = await env.DB.prepare(
          `SELECT id,order_code,customer_name,phone,address,district,
                  subtotal,delivery_fee,total,status,payment_method,created_at
           FROM orders
           WHERE user_id=?
           ORDER BY id DESC`
        ).bind(currentUser.id).all();

        const orders = result.results || [];

        if (orders.length) {
          const ids = orders.map(o => o.id);
          const marks = ids.map(() => "?").join(",");

          const itemResult = await env.DB.prepare(
            `SELECT order_id,product_id,product_name,unit_price,quantity,
                    selected_size,selected_color
             FROM order_items
             WHERE order_id IN (${marks})
             ORDER BY order_id DESC`
          ).bind(...ids).all();

          const grouped = new Map();

          for (const item of itemResult.results || []) {
            if (!grouped.has(item.order_id)) {
              grouped.set(item.order_id, []);
            }

            grouped.get(item.order_id).push(item);
          }

          for (const order of orders) {
            order.items = grouped.get(order.id) || [];
          }
        }

        return json(orders, 200, headers);
      }

      
      // CUSTOMER CANCELLATION REQUEST
      const cancelRequestMatch = path.match(
        /^\/api\/my-orders\/(\d+)\/cancellation-request$/
      );

      if (cancelRequestMatch && request.method === "POST") {
        if (!customerOnly(currentUser)) {
          return json({
            error: "Customer access required"
          }, 403, headers);
        }

        const orderId = Number(cancelRequestMatch[1]);
        const b = await body(request);

        const allowedReasons = [
          "ভুল পণ্য অর্ডার করেছি",
          "ভুল ঠিকানা দিয়েছি",
          "অন্য জায়গা থেকে কিনেছি",
          "অর্ডারটি আর প্রয়োজন নেই",
          "Other"
        ];

        const reason = String(b.reason || "").trim();
        const otherReason = String(b.otherReason || "").trim();

        if (!Number.isSafeInteger(orderId) || orderId <= 0) {
          return json({ error: "Invalid order ID" }, 400, headers);
        }

        if (!allowedReasons.includes(reason)) {
          return json({
            error: "সঠিক কারণ নির্বাচন করুন।"
          }, 400, headers);
        }

        if (reason === "Other" && !otherReason) {
          return json({
            error: "অনুগ্রহ করে কারণ লিখুন।"
          }, 400, headers);
        }

        if (otherReason.length > 500) {
          return json({
            error: "কারণ ৫০০ অক্ষরের মধ্যে লিখুন।"
          }, 400, headers);
        }

        const order = await env.DB.prepare(
          `SELECT id,status
           FROM orders
           WHERE id=? AND user_id=?`
        ).bind(orderId, currentUser.id).first();

        if (!order) {
          return json({
            error: "অর্ডারটি পাওয়া যায়নি।"
          }, 404, headers);
        }

        if (order.status === "cancelled") {
          return json({
            error: "এই অর্ডার ইতিমধ্যে Cancelled।"
          }, 409, headers);
        }

        const pending = await env.DB.prepare(
          `SELECT id FROM cancellation_requests
           WHERE order_id=? AND status='pending'
           LIMIT 1`
        ).bind(orderId).first();

        if (pending) {
          return json({
            error: "এই অর্ডারের একটি আবেদন ইতিমধ্যে অপেক্ষমাণ আছে।"
          }, 409, headers);
        }

        const now = new Date().toISOString();

        await env.DB.batch([
          env.DB.prepare(
            `INSERT INTO cancellation_requests
             (order_id,user_id,reason,other_reason,status,created_at)
             VALUES(?,?,?,?, 'pending', ?)`
          ).bind(
            orderId,
            currentUser.id,
            reason,
            reason === "Other" ? otherReason : "",
            now
          ),

          env.DB.prepare(
            `UPDATE orders
             SET cancellation_request_status='pending',
                 cancellation_request_reason=?,
                 cancellation_request_other=?,
                 cancellation_requested_at=?
             WHERE id=? AND user_id=?`
          ).bind(
            reason,
            reason === "Other" ? otherReason : "",
            now,
            orderId,
            currentUser.id
          )
        ]);

        return json({
          ok: true,
          message: "আপনার Cancellation Request Admin-এর কাছে পাঠানো হয়েছে।",
          status: "pending"
        }, 201, headers);
      }

      // LIST CUSTOMER ADDRESSES
      if (path === "/api/addresses" && request.method === "GET") {
        if (!customerOnly(currentUser)) {
          return json({
            error: "Customer access required"
          }, 403, headers);
        }

        const result = await env.DB.prepare(
          `SELECT id,label,customer_name,phone,district,address,is_default,created_at
           FROM customer_addresses
           WHERE user_id=?
           ORDER BY is_default DESC,id DESC`
        ).bind(currentUser.id).all();

        return json(result.results, 200, headers);
      }

      // CREATE CUSTOMER ADDRESS
      if (path === "/api/addresses" && request.method === "POST") {
        if (!customerOnly(currentUser)) {
          return json({
            error: "Customer access required"
          }, 403, headers);
        }

        const b = await body(request);

        const label = String(b.label || "Home").trim();
        const customerName = String(b.customerName || "").trim();
        const phone = String(b.phone || "").trim();
        const district = String(b.district || "").trim();
        const address = String(b.address || "").trim();
        const isDefault = b.isDefault ? 1 : 0;

        if (!customerName || !phone || !district || !address) {
          return json({
            error: "নাম, ফোন, জেলা এবং ঠিকানা পূরণ করুন।"
          }, 400, headers);
        }

        if (isDefault) {
          await env.DB.prepare(
            "UPDATE customer_addresses SET is_default=0 WHERE user_id=?"
          ).bind(currentUser.id).run();
        }

        const result = await env.DB.prepare(
          `INSERT INTO customer_addresses
           (user_id,label,customer_name,phone,district,address,is_default)
           VALUES(?,?,?,?,?,?,?)`
        ).bind(
          currentUser.id,
          label,
          customerName,
          phone,
          district,
          address,
          isDefault
        ).run();

        return json({
          ok: true,
          id: result.meta.last_row_id
        }, 201, headers);
      }

      // EDIT OR DELETE CUSTOMER ADDRESS
      const addressMatch = path.match(
        /^\/api\/addresses\/(\d+)$/
      );

      if (addressMatch) {
        if (!customerOnly(currentUser)) {
          return json({
            error: "Customer access required"
          }, 403, headers);
        }

        const addressId = Number(addressMatch[1]);

        const existing = await env.DB.prepare(
          "SELECT id FROM customer_addresses WHERE id=? AND user_id=?"
        ).bind(addressId, currentUser.id).first();

        if (!existing) {
          return json({
            error: "Address not found"
          }, 404, headers);
        }

        if (request.method === "DELETE") {
          await env.DB.prepare(
            "DELETE FROM customer_addresses WHERE id=? AND user_id=?"
          ).bind(addressId, currentUser.id).run();

          return json({
            ok: true
          }, 200, headers);
        }

        if (request.method === "PATCH") {
          const b = await body(request);

          const label = String(b.label || "Home").trim();
          const customerName = String(b.customerName || "").trim();
          const phone = String(b.phone || "").trim();
          const district = String(b.district || "").trim();
          const address = String(b.address || "").trim();
          const isDefault = b.isDefault ? 1 : 0;

          if (!customerName || !phone || !district || !address) {
            return json({
              error: "নাম, ফোন, জেলা এবং ঠিকানা পূরণ করুন।"
            }, 400, headers);
          }

          if (isDefault) {
            await env.DB.prepare(
              "UPDATE customer_addresses SET is_default=0 WHERE user_id=?"
            ).bind(currentUser.id).run();
          }

          await env.DB.prepare(
            `UPDATE customer_addresses
             SET label=?,customer_name=?,phone=?,district=?,address=?,is_default=?
             WHERE id=? AND user_id=?`
          ).bind(
            label,
            customerName,
            phone,
            district,
            address,
            isDefault,
            addressId,
            currentUser.id
          ).run();

          return json({
            ok: true
          }, 200, headers);
        }
      }

      // GET CUSTOMER WISHLIST
      if (path === "/api/wishlist" && request.method === "GET") {
        if (!customerOnly(currentUser)) {
          return json({
            error: "Customer access required"
          }, 403, headers);
        }

        const result = await env.DB.prepare(
          `SELECT p.*,c.name_en AS category_en,c.name_bn AS category_bn
           FROM wishlist w
           INNER JOIN products p ON p.id=w.product_id
           LEFT JOIN categories c ON c.id=p.category_id
           WHERE w.user_id=? AND p.active=1
           ORDER BY p.created_at DESC`
        ).bind(currentUser.id).all();

        return json(result.results, 200, headers);
      }

      // ADD TO WISHLIST
      if (path === "/api/wishlist" && request.method === "POST") {
        if (!customerOnly(currentUser)) {
          return json({
            error: "Customer access required"
          }, 403, headers);
        }

        const b = await body(request);
        const productId = Number(b.productId);

        if (!Number.isSafeInteger(productId) || productId <= 0) {
          return json({
            error: "Invalid product."
          }, 400, headers);
        }

        const product = await env.DB.prepare(
          "SELECT id FROM products WHERE id=? AND active=1"
        ).bind(productId).first();

        if (!product) {
          return json({
            error: "Product not found."
          }, 404, headers);
        }

        await env.DB.prepare(
          "INSERT OR IGNORE INTO wishlist (user_id,product_id) VALUES(?,?)"
        ).bind(currentUser.id, productId).run();

        return json({
          ok: true
        }, 201, headers);
      }

      // REMOVE FROM WISHLIST
      const wishlistMatch = path.match(
        /^\/api\/wishlist\/(\d+)$/
      );

      if (wishlistMatch && request.method === "DELETE") {
        if (!customerOnly(currentUser)) {
          return json({
            error: "Customer access required"
          }, 403, headers);
        }

        await env.DB.prepare(
          "DELETE FROM wishlist WHERE user_id=? AND product_id=?"
        ).bind(
          currentUser.id,
          Number(wishlistMatch[1])
        ).run();

        return json({
          ok: true
        }, 200, headers);
      }

      // ADMIN ROUTES
      if (path.startsWith("/api/admin/")) {
        if (!currentUser || currentUser.role !== "admin") {
          return json({
            error: "Admin access required"
          }, 403, headers);
        }

        // ADMIN CUSTOMER LIST
        if (path === "/api/admin/customers" && request.method === "GET") {
          const result = await env.DB.prepare(
            `SELECT
               u.id,
               u.name,
               u.email,
               u.phone,
               COUNT(o.id) AS total_orders,
               COALESCE(
                 SUM(
                   CASE
                     WHEN o.status != 'cancelled' THEN o.total
                     ELSE 0
                   END
                 ), 0
               ) AS total_spent
             FROM users u
             LEFT JOIN orders o ON o.user_id = u.id
             WHERE u.role = 'customer'
             GROUP BY u.id, u.name, u.email, u.phone
             ORDER BY u.id DESC
             LIMIT 500`
          ).all();

          return json({
            ok: true,
            customers: result.results || []
          }, 200, headers);
        }

        // ADMIN SUMMARY
        if (path === "/api/admin/summary" && request.method === "GET") {
          const [orders, customers, products, sales] = await Promise.all([
            env.DB.prepare("SELECT COUNT(*) AS n FROM orders").first(),
            env.DB.prepare("SELECT COUNT(*) AS n FROM users WHERE role='customer'").first(),
            env.DB.prepare("SELECT COUNT(*) AS n FROM products").first(),
            env.DB.prepare(
              "SELECT COALESCE(SUM(total),0) AS n FROM orders WHERE status!='cancelled'"
            ).first()
          ]);

          return json({
            orders: orders.n,
            customers: customers.n,
            products: products.n,
            sales: sales.n
          }, 200, headers);
        }

        // ADD PRODUCT WITH GALLERY, SIZE AND COLOR
        if (path === "/api/admin/products" && request.method === "POST") {
          const b = await body(request);

          const nameEn = String(b.nameEn || "").trim();
          const nameBn = String(b.nameBn || "").trim();
          const price = Number(b.price);
          const stock = Number(b.stock);

          if (
            !nameEn ||
            !nameBn ||
            !Number.isFinite(price) ||
            price < 0 ||
            !Number.isSafeInteger(stock) ||
            stock < 0
          ) {
            return json({
              error: "Product name, valid price and stock required."
            }, 400, headers);
          }

          const imageCheck = validateProductImages(b.images);

          if (!imageCheck.ok) {
            return json({
              error: imageCheck.error
            }, 400, headers);
          }

          const sizeCheck = validateProductOptions(b.sizes, "size");

          if (!sizeCheck.ok) {
            return json({
              error: sizeCheck.error
            }, 400, headers);
          }

          const colorCheck = validateProductOptions(b.colors, "color");

          if (!colorCheck.ok) {
            return json({
              error: colorCheck.error
            }, 400, headers);
          }

          let categoryId = null;

          if (b.categoryId !== "" && b.categoryId != null) {
            categoryId = Number(b.categoryId);

            if (!Number.isSafeInteger(categoryId) || categoryId <= 0) {
              return json({
                error: "Invalid category."
              }, 400, headers);
            }

            const category = await env.DB.prepare(
              "SELECT id FROM categories WHERE id=?"
            ).bind(categoryId).first();

            if (!category) {
              return json({
                error: "Category not found."
              }, 404, headers);
            }
          }

          const images = imageCheck.images;

          const comparePrice =
            b.comparePrice === "" || b.comparePrice == null
              ? null
              : Number(b.comparePrice);

          if (
            comparePrice !== null &&
            (!Number.isFinite(comparePrice) || comparePrice < 0)
          ) {
            return json({
              error: "Invalid compare price."
            }, 400, headers);
          }

          await env.DB.prepare(
            `INSERT INTO products
             (category_id,name_en,name_bn,description_en,
              description_bn,price,compare_price,image_url,
              images_json,stock,sizes_json,colors_json)
             VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`
          ).bind(
            categoryId,
            nameEn,
            nameBn,
            String(b.descriptionEn || ""),
            String(b.descriptionBn || ""),
            price,
            comparePrice,
            images[0],
            JSON.stringify(images),
            stock,
            JSON.stringify(sizeCheck.values),
            JSON.stringify(colorCheck.values)
          ).run();

          return json({
            ok: true,
            message: "Product created with gallery, sizes and colors."
          }, 201, headers);
        }

        // EDIT PRODUCT WITH GALLERY, SIZE AND COLOR
        const editProductMatch = path.match(
          /^\/api\/admin\/products\/(\d+)$/
        );

        if (editProductMatch && request.method === "PATCH") {
          const productId = Number(editProductMatch[1]);

          if (!Number.isSafeInteger(productId) || productId <= 0) {
            return json({
              error: "Invalid product ID."
            }, 400, headers);
          }

          const existing = await env.DB.prepare(
            `SELECT id,image_url,images_json,sizes_json,colors_json
             FROM products WHERE id=?`
          ).bind(productId).first();

          if (!existing) {
            return json({
              error: "Product not found."
            }, 404, headers);
          }

          const b = await body(request);

          const nameEn = String(b.nameEn || "").trim();
          const nameBn = String(b.nameBn || "").trim();
          const descriptionEn = String(b.descriptionEn || "");
          const descriptionBn = String(b.descriptionBn || "");
          const price = Number(b.price);
          const stock = Number(b.stock);

          const comparePrice =
            b.comparePrice === "" || b.comparePrice == null
              ? null
              : Number(b.comparePrice);

          if (
            !nameEn ||
            !nameBn ||
            !Number.isFinite(price) ||
            price < 0 ||
            !Number.isSafeInteger(stock) ||
            stock < 0 ||
            (
              comparePrice !== null &&
              (!Number.isFinite(comparePrice) || comparePrice < 0)
            )
          ) {
            return json({
              error: "সঠিক Product Name, Price এবং Stock দিন।"
            }, 400, headers);
          }

          let categoryId = null;

          if (b.categoryId !== "" && b.categoryId != null) {
            categoryId = Number(b.categoryId);

            if (!Number.isSafeInteger(categoryId) || categoryId <= 0) {
              return json({
                error: "Invalid category."
              }, 400, headers);
            }

            const category = await env.DB.prepare(
              "SELECT id FROM categories WHERE id=?"
            ).bind(categoryId).first();

            if (!category) {
              return json({
                error: "Category not found."
              }, 404, headers);
            }
          }

          let imageUrl = existing.image_url || "";
          let imagesJson = existing.images_json || null;

          if (Array.isArray(b.images)) {
            const imageCheck = validateProductImages(b.images);

            if (!imageCheck.ok) {
              return json({
                error: imageCheck.error
              }, 400, headers);
            }

            imageUrl = imageCheck.images[0];
            imagesJson = JSON.stringify(imageCheck.images);

          } else if (typeof b.imageUrl === "string") {
            imageUrl = b.imageUrl.trim();

            if (imagesJson) {
              try {
                const oldImages = JSON.parse(imagesJson);

                if (Array.isArray(oldImages) && oldImages.length) {
                  oldImages[0] = imageUrl;
                  imagesJson = JSON.stringify(oldImages);
                }
              } catch {
                imagesJson = null;
              }
            }
          }

          let sizes = parseProductOptions(existing.sizes_json);
          let colors = parseProductOptions(existing.colors_json);

          if (Object.prototype.hasOwnProperty.call(b, "sizes")) {
            const sizeCheck = validateProductOptions(b.sizes, "size");

            if (!sizeCheck.ok) {
              return json({
                error: sizeCheck.error
              }, 400, headers);
            }

            sizes = sizeCheck.values;
          }

          if (Object.prototype.hasOwnProperty.call(b, "colors")) {
            const colorCheck = validateProductOptions(b.colors, "color");

            if (!colorCheck.ok) {
              return json({
                error: colorCheck.error
              }, 400, headers);
            }

            colors = colorCheck.values;
          }

          await env.DB.prepare(
            `UPDATE products
             SET category_id=?,
                 name_en=?,
                 name_bn=?,
                 description_en=?,
                 description_bn=?,
                 price=?,
                 compare_price=?,
                 image_url=?,
                 images_json=?,
                 stock=?,
                 sizes_json=?,
                 colors_json=?
             WHERE id=?`
          ).bind(
            categoryId,
            nameEn,
            nameBn,
            descriptionEn,
            descriptionBn,
            price,
            comparePrice,
            imageUrl,
            imagesJson,
            stock,
            JSON.stringify(sizes),
            JSON.stringify(colors),
            productId
          ).run();

          return json({
            ok: true,
            message: "Product updated with gallery, sizes and colors.",
            productId
          }, 200, headers);
        }

        // DELETE PRODUCT (SOFT DELETE)
        const deleteProductMatch = path.match(
          /^\/api\/admin\/products\/(\d+)$/
        );

        if (deleteProductMatch && request.method === "DELETE") {
          const productId = Number(deleteProductMatch[1]);

          if (!Number.isSafeInteger(productId) || productId <= 0) {
            return json({
              error: "Invalid product ID."
            }, 400, headers);
          }

          const existing = await env.DB.prepare(
            "SELECT id,active FROM products WHERE id=?"
          ).bind(productId).first();

          if (!existing) {
            return json({
              error: "Product not found."
            }, 404, headers);
          }

          if (Number(existing.active) === 0) {
            return json({
              error: "Product already deleted."
            }, 409, headers);
          }

          await env.DB.prepare(
            "UPDATE products SET active=0 WHERE id=?"
          ).bind(productId).run();

          return json({
            ok: true,
            message: "Product deleted successfully.",
            productId
          }, 200, headers);
        }

        // ADMIN ORDERS
        if (path === "/api/admin/orders" && request.method === "GET") {
          const result = await env.DB.prepare(
            `SELECT id,order_code,customer_name,phone,address,district,
                    subtotal,delivery_fee,total,payment_method,status,created_at
             FROM orders
             ORDER BY id DESC LIMIT 200`
          ).all();

          const orders = result.results || [];

          if (orders.length) {
            const ids = orders.map(o => o.id);
            const marks = ids.map(() => "?").join(",");

            const itemResult = await env.DB.prepare(
              `SELECT order_id,product_id,product_name,unit_price,quantity,
                      selected_size,selected_color
               FROM order_items
               WHERE order_id IN (${marks})
               ORDER BY order_id DESC`
            ).bind(...ids).all();

            const grouped = new Map();

            for (const item of itemResult.results || []) {
              if (!grouped.has(item.order_id)) {
                grouped.set(item.order_id, []);
              }

              grouped.get(item.order_id).push(item);
            }

            for (const order of orders) {
              order.items = grouped.get(order.id) || [];
            }
          }

          return json(orders, 200, headers);
        }

        // ADMIN UPDATE ORDER STATUS
        const statusMatch = path.match(
          /^\/api\/admin\/orders\/(\d+)$/
        );

        if (statusMatch && request.method === "PATCH") {
          const b = await body(request);

          if (![
            "pending",
            "confirmed",
            "shipped",
            "delivered",
            "cancelled"
          ].includes(b.status)) {
            return json({
              error: "Invalid status"
            }, 400, headers);
          }

          const orderId = Number(statusMatch[1]);

          if (!Number.isSafeInteger(orderId) || orderId <= 0) {
            return json({
              error: "Invalid order ID"
            }, 400, headers);
          }

          const existingOrder = await env.DB.prepare(
            "SELECT id,status FROM orders WHERE id=?"
          ).bind(orderId).first();

          if (!existingOrder) {
            return json({
              error: "Order not found"
            }, 404, headers);
          }

          if (
            b.status === "cancelled" &&
            existingOrder.status !== "cancelled"
          ) {
            const orderItems = await env.DB.prepare(
              `SELECT product_id,SUM(quantity) AS quantity
               FROM order_items
               WHERE order_id=?
               GROUP BY product_id`
            ).bind(orderId).all();

            const statements = [
              env.DB.prepare(
                "UPDATE orders SET status='cancelled' WHERE id=?"
              ).bind(orderId)
            ];

            for (const item of orderItems.results || []) {
              if (item.product_id && item.quantity > 0) {
                statements.push(
                  env.DB.prepare(
                    "UPDATE products SET stock=stock+? WHERE id=?"
                  ).bind(item.quantity, item.product_id)
                );
              }
            }

            await env.DB.batch(statements);

          } else {
            await env.DB.prepare(
              "UPDATE orders SET status=? WHERE id=?"
            ).bind(b.status, orderId).run();
          }

          return json({
            ok: true
          }, 200, headers);
        }
      }

      return json({
        error: "Not found"
      }, 404, headers);

    } catch (e) {
      console.error("NOORAA API ERROR:", e);

      const errorMessage = String(
        e?.message || e || "Unknown error"
      );

      return json({
        error: env.DEBUG_ERRORS === "true"
          ? "DEBUG ERROR: " + errorMessage
          : "Server error"
      }, 500, headers);
    }
  }
};
