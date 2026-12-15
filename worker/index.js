
const json = (data, status = 200, headers = {}) =>
  new Response(JSON.stringify(data), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      ...headers
    }
  });

const enc = new TextEncoder();

const b64 = buf =>
  btoa(String.fromCharCode(...new Uint8Array(buf)))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");

const fromB64 = s => {
  const v = s.replace(/-/g, "+").replace(/_/g, "/");
  return Uint8Array.from(
    atob(v + "=".repeat((4 - v.length % 4) % 4)),
    c => c.charCodeAt(0)
  );
};

async function hashPassword(password, salt) {
  const key = await crypto.subtle.importKey(
    "raw", enc.encode(password), "PBKDF2", false, ["deriveBits"]
  );
  const bits = await crypto.subtle.deriveBits({
    name: "PBKDF2",
    salt,
    iterations: 100000,
    hash: "SHA-256"
  }, key, 256);
  return b64(bits);
}

async function sign(payload, secret) {
  const h = b64(enc.encode(JSON.stringify({
    alg: "HS256", typ: "JWT"
  })));
  const p = b64(enc.encode(JSON.stringify(payload)));
  const key = await crypto.subtle.importKey(
    "raw", enc.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false, ["sign"]
  );
  const s = b64(await crypto.subtle.sign(
    "HMAC", key, enc.encode(`${h}.${p}`)
  ));
  return `${h}.${p}.${s}`;
}

async function verify(token, secret) {
  try {
    const parts = token.split(".");
    if (parts.length !== 3) return null;

    const [h, p, s] = parts;
    const key = await crypto.subtle.importKey(
      "raw", enc.encode(secret),
      { name: "HMAC", hash: "SHA-256" },
      false, ["verify"]
    );

    const valid = await crypto.subtle.verify(
      "HMAC", key, fromB64(s), enc.encode(`${h}.${p}`)
    );
    if (!valid) return null;

    const data = JSON.parse(
      new TextDecoder().decode(fromB64(p))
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
  return "NR" + Date.now().toString().slice(-8) +
    Math.floor(Math.random() * 90 + 10);
}

function validEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email || "");
}

function requireDB(env) {
  if (!env.DB) throw new Error("D1 database binding DB is missing.");
}

function customerOnly(user) {
  return user && user.role === "customer";
}

async function getUser(env, tokenUser) {
  if (!tokenUser?.sub) return null;
  return env.DB.prepare(
    "SELECT id,name,email,phone,role FROM users WHERE id=?"
  ).bind(tokenUser.sub).first();
}

function validateProductImages(images) {
  if (!Array.isArray(images) || images.length < 2) {
    return { ok: false, error: "প্রতিটি পণ্যের জন্য কমপক্ষে ২টি ছবি দিন।" };
  }

  const cleaned = images.map(x =>
    typeof x === "string" ? x.trim() : ""
  );

  for (const image of cleaned) {
    try {
      const u = new URL(image);
      if (!["http:", "https:"].includes(u.protocol) || !u.hostname) {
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

  const cleaned = values.map(v => String(v || "").trim()).filter(Boolean);

  if (cleaned.length > 30) {
    return { ok: false, error: `Maximum 30 ${label} options allowed.` };
  }

  if (new Set(cleaned.map(v => v.toLowerCase())).size !== cleaned.length) {
    return { ok: false, error: `Duplicate ${label} options are not allowed.` };
  }

  return { ok: true, values: cleaned };
}

function parseProductOptions(value) {
  try {
    const a = JSON.parse(value || "[]");
    return Array.isArray(a) ? a : [];
  } catch {
    return [];
  }
}

function optionMatches(selected, options) {
  if (!options.length) return !selected;
  if (!selected) return false;
  return options.some(x =>
    String(x).toLowerCase() === String(selected).toLowerCase()
  );
}


async function attachOrderDetails(env, orders) {
  if (!orders.length) return orders;

  const ids = orders.map(o => o.id);
  const marks = ids.map(() => "?").join(",");

  const [
    itemResult,
    historyResult,
    cancellationResult
  ] = await Promise.all([

    env.DB.prepare(
      `SELECT
         oi.order_id,oi.product_id,oi.product_name,oi.unit_price,
         oi.quantity,oi.selected_size,oi.selected_color,
         p.image_url,p.images_json
       FROM order_items oi
       LEFT JOIN products p ON p.id=oi.product_id
       WHERE oi.order_id IN (${marks})
       ORDER BY oi.id ASC`
    ).bind(...ids).all(),

    env.DB.prepare(
      `SELECT order_id,old_status,new_status,changed_by_role,
              note,created_at
       FROM order_status_history
       WHERE order_id IN (${marks})
       ORDER BY id ASC`
    ).bind(...ids).all(),

    env.DB.prepare(
      `SELECT
         order_id,
         reason,
         other_reason,
         status AS request_status,
         admin_note,
         created_at AS requested_at,
         reviewed_at
       FROM cancellation_requests
       WHERE order_id IN (${marks})
       ORDER BY id DESC`
    ).bind(...ids).all()

  ]);

  const items = new Map();
  const histories = new Map();
  const cancellations = new Map();

  for (const item of itemResult.results || []) {
    if (!items.has(item.order_id)) {
      items.set(item.order_id, []);
    }

    items.get(item.order_id).push(item);
  }

  for (const event of historyResult.results || []) {
    if (!histories.has(event.order_id)) {
      histories.set(event.order_id, []);
    }

    histories.get(event.order_id).push(event);
  }

  // Keep only the latest cancellation request per order
  for (const request of cancellationResult.results || []) {
    if (!cancellations.has(request.order_id)) {
      cancellations.set(request.order_id, request);
    }
  }

  for (const order of orders) {
    order.items = items.get(order.id) || [];
    order.history = histories.get(order.id) || [];

    const request = cancellations.get(order.id);

    order.cancellation_request_admin_note =
      request?.admin_note || "";

    order.cancellation_request_reviewed_at =
      request?.reviewed_at ||
      order.cancellation_reviewed_at ||
      "";

    order.cancellation_request_requested_at =
      request?.requested_at ||
      order.cancellation_requested_at ||
      "";

    if (request) {
      order.cancellation_request_status =
        request.request_status || order.cancellation_request_status;

      order.cancellation_request_reason =
        request.reason || order.cancellation_request_reason;

      order.cancellation_request_other =
        request.other_reason || order.cancellation_request_other;
    }
  }

  return orders;
}

export default {
  async fetch(request, env) {
    const headers = cors(request, env);

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers });
    }

    const url = new URL(request.url);
    const path = url.pathname;

    try {
      // HEALTH
      if (path === "/api/health" && request.method === "GET") {
        return json({ ok: true, service: "NOORAA API" }, 200, headers);
      }

      // DATABASE CHECK
      if (path === "/api/db-check" && request.method === "GET") {
        requireDB(env);
        const r = await env.DB.prepare(
          "SELECT COUNT(*) AS total FROM users"
        ).first();
        return json({
          ok: true,
          database: "connected",
          users: r.total
        }, 200, headers);
      }

      // ADMIN SETUP
      if (path === "/api/setup-admin" && request.method === "POST") {
        const b = await body(request);

        if (!env.ADMIN_SETUP_KEY) {
          return json({ error: "ADMIN_SETUP_KEY secret is missing." }, 500, headers);
        }
        if (b.setupKey !== env.ADMIN_SETUP_KEY) {
          return json({ error: "Invalid setup key." }, 403, headers);
        }
        if (!b.name || !validEmail(b.email) ||
            !b.password || b.password.length < 12) {
          return json({
            error: "Name, valid email and 12+ character password required."
          }, 400, headers);
        }

        requireDB(env);
        const count = await env.DB.prepare(
          "SELECT COUNT(*) AS n FROM users WHERE role='admin'"
        ).first();

        if (count.n > 0) {
          return json({ error: "Admin already exists." }, 409, headers);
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

        if (!b.name || !validEmail(b.email) ||
            !b.password || b.password.length < 8) {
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

          return json({ ok: true, message: "Registration successful." }, 201, headers);
        } catch (e) {
          if (String(e.message || e).toLowerCase().includes("unique")) {
            return json({ error: "এই ইমেইল দিয়ে অ্যাকাউন্ট আছে।" }, 409, headers);
          }
          throw e;
        }
      }

      // LOGIN
      if (path === "/api/login" && request.method === "POST") {
        const b = await body(request);
        if (!env.JWT_SECRET) {
          return json({ error: "JWT_SECRET is missing." }, 500, headers);
        }

        requireDB(env);
        const user = await env.DB.prepare(
          `SELECT id,name,email,phone,password_hash,password_salt,role
           FROM users WHERE email=? COLLATE NOCASE`
        ).bind((b.email || "").trim()).first();

        if (!user) {
          return json({ error: "ইমেইল বা পাসওয়ার্ড সঠিক নয়।" }, 401, headers);
        }

        const digest = await hashPassword(
          b.password || "", fromB64(user.password_salt)
        );

        if (digest !== user.password_hash) {
          return json({ error: "ইমেইল বা পাসওয়ার্ড সঠিক নয়।" }, 401, headers);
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
        const r = await env.DB.prepare(
          "SELECT id,name_en,name_bn,slug FROM categories ORDER BY name_en"
        ).all();
        return json(r.results, 200, headers);
      }

      // PUBLIC PRODUCTS
      if (path === "/api/products" && request.method === "GET") {
        requireDB(env);
        const q = url.searchParams.get("q") || "";
        const cat = url.searchParams.get("category") || "";

        let sql = `
          SELECT p.*,c.name_en AS category_en,c.name_bn AS category_bn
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

        const r = await env.DB.prepare(sql).bind(...args).all();
        return json(r.results, 200, headers);
      }

      // AUTHENTICATED USER
      const tokenUser = await auth(request, env);
      let currentUser = null;

      if (tokenUser) {
        requireDB(env);
        currentUser = await getUser(env, tokenUser);
      }

      // CURRENT USER
      if (path === "/api/me" && request.method === "GET") {
        if (!currentUser) return json({ error: "Login required" }, 401, headers);
        return json({ user: currentUser }, 200, headers);
      }

      // CUSTOMER PROFILE
      if (path === "/api/profile" && request.method === "PATCH") {
        if (!customerOnly(currentUser)) {
          return json({ error: "Customer access required" }, 403, headers);
        }
        const b = await body(request);
        const name = String(b.name || "").trim();
        const phone = String(b.phone || "").trim();

        if (!name) return json({ error: "নাম লিখুন।" }, 400, headers);

        await env.DB.prepare(
          "UPDATE users SET name=?,phone=? WHERE id=?"
        ).bind(name, phone, currentUser.id).run();

        return json({
          ok: true,
          user: await getUser(env, { sub: currentUser.id })
        }, 200, headers);
      }

      // CHANGE PASSWORD
      if (path === "/api/password" && request.method === "PATCH") {
        if (!customerOnly(currentUser)) {
          return json({ error: "Customer access required" }, 403, headers);
        }

        const b = await body(request);
        if (!b.currentPassword || !b.newPassword || b.newPassword.length < 8) {
          return json({
            error: "বর্তমান Password এবং কমপক্ষে ৮ অক্ষরের নতুন Password দিন।"
          }, 400, headers);
        }

        const account = await env.DB.prepare(
          "SELECT password_hash,password_salt FROM users WHERE id=?"
        ).bind(currentUser.id).first();

        const oldDigest = await hashPassword(
          b.currentPassword, fromB64(account.password_salt)
        );

        if (oldDigest !== account.password_hash) {
          return json({ error: "বর্তমান Password সঠিক নয়।" }, 401, headers);
        }

        const salt = crypto.getRandomValues(new Uint8Array(16));
        const digest = await hashPassword(b.newPassword, salt);

        await env.DB.prepare(
          "UPDATE users SET password_hash=?,password_salt=? WHERE id=?"
        ).bind(digest, b64(salt), currentUser.id).run();

        return json({ ok: true, message: "Password changed successfully." }, 200, headers);
      }

      // CREATE ORDER
      if (path === "/api/orders" && request.method === "POST") {
        if (!currentUser) {
          return json({ error: "অর্ডার করতে আগে লগইন করুন।" }, 401, headers);
        }

        const b = await body(request);

        if (!b.customerName || !b.phone || !b.address || !b.district ||
            !Array.isArray(b.items) || !b.items.length) {
          return json({ error: "সব তথ্য পূরণ করুন।" }, 400, headers);
        }

        if (!["COD", "bKash", "Nagad"].includes(b.paymentMethod)) {
          return json({ error: "Payment method invalid" }, 400, headers);
        }

        const requested = [];
        const productIds = new Set();

        for (const item of b.items) {
          const id = Number(item.productId);
          const qty = Number(item.quantity);
          const selectedSize = String(item.selectedSize || "").trim();
          const selectedColor = String(item.selectedColor || "").trim();

          if (!Number.isSafeInteger(id) || id <= 0 ||
              !Number.isSafeInteger(qty) || qty <= 0 || qty > 20) {
            return json({ error: "Invalid cart quantity." }, 400, headers);
          }

          requested.push({ id, qty, selectedSize, selectedColor });
          productIds.add(id);
        }

        const ids = [...productIds];
        const marks = ids.map(() => "?").join(",");

        const rows = await env.DB.prepare(
          `SELECT id,name_en,price,stock,sizes_json,colors_json
           FROM products WHERE active=1 AND id IN (${marks})`
        ).bind(...ids).all();

        const productMap = new Map(
          rows.results.map(p => [Number(p.id), p])
        );
        const variants = new Map();

        for (const item of requested) {
          const p = productMap.get(item.id);
          if (!p) {
            return json({ error: "একটি পণ্য আর পাওয়া যাচ্ছে না।" }, 409, headers);
          }

          if (!optionMatches(item.selectedSize, parseProductOptions(p.sizes_json))) {
            return json({ error: `পণ্য ${p.name_en}: সঠিক Size নির্বাচন করুন।` }, 400, headers);
          }

          if (!optionMatches(item.selectedColor, parseProductOptions(p.colors_json))) {
            return json({ error: `পণ্য ${p.name_en}: সঠিক Color নির্বাচন করুন।` }, 400, headers);
          }

          const key = `${item.id}|${item.selectedSize.toLowerCase()}|${item.selectedColor.toLowerCase()}`;

          if (!variants.has(key)) {
            variants.set(key, {
              p,
              qty: 0,
              selectedSize: item.selectedSize,
              selectedColor: item.selectedColor
            });
          }
          variants.get(key).qty += item.qty;
        }

        const normalized = [...variants.values()];
        const totals = new Map();

        for (const item of normalized) {
          const id = Number(item.p.id);
          totals.set(id, (totals.get(id) || 0) + item.qty);
        }

        for (const [id, qty] of totals) {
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
        const now = new Date().toISOString();

        const result = await env.DB.prepare(
          `INSERT INTO orders
           (user_id,order_code,customer_name,phone,address,district,
            payment_method,subtotal,delivery_fee,total,status,created_at)
           VALUES(?,?,?,?,?,?,?,?,?,?,'pending',?)`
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
          total,
          now
        ).run();

        const orderId = result.meta.last_row_id;
        const statements = [];

        for (const item of normalized) {
          statements.push(env.DB.prepare(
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
          ));
        }

        for (const [id, qty] of totals) {
          statements.push(env.DB.prepare(
            `UPDATE products SET stock=stock-?
             WHERE id=? AND active=1 AND stock>=?`
          ).bind(qty, id, qty));
        }

        statements.push(env.DB.prepare(
          `INSERT INTO order_status_history
           (order_id,old_status,new_status,changed_by,changed_by_role,note,created_at)
           VALUES(?,'','pending',?,'system','Order placed',?)`
        ).bind(orderId, currentUser.id, now));

        await env.DB.batch(statements);

        return json({
          ok: true,
          orderCode: code,
          total
        }, 201, headers);
      }

      // CUSTOMER ORDER HISTORY
      if (path === "/api/my-orders" && request.method === "GET") {
        if (!customerOnly(currentUser)) {
          return json({ error: "Customer access required" }, 403, headers);
        }

        const r = await env.DB.prepare(
          `SELECT id,order_code,customer_name,phone,address,district,
                  subtotal,delivery_fee,total,status,payment_method,created_at,
                  cancellation_request_status,cancellation_request_reason,
                  cancellation_request_other,cancellation_requested_at,
                  cancellation_reviewed_at,cancellation_reason
           FROM orders WHERE user_id=? ORDER BY id DESC`
        ).bind(currentUser.id).all();

        const orders = await attachOrderDetails(env, r.results || []);
        return json(orders, 200, headers);
      }

      // CUSTOMER CANCELLATION REQUEST
      const cancelRequestMatch = path.match(
        /^\/api\/my-orders\/(\d+)\/cancellation-request$/
      );

      if (cancelRequestMatch && request.method === "POST") {
        if (!customerOnly(currentUser)) {
          return json({ error: "Customer access required" }, 403, headers);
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
          return json({ error: "সঠিক কারণ নির্বাচন করুন।" }, 400, headers);
        }

        if (reason === "Other" && !otherReason) {
          return json({ error: "অনুগ্রহ করে কারণ লিখুন।" }, 400, headers);
        }

        if (otherReason.length > 500) {
          return json({ error: "কারণ ৫০০ অক্ষরের মধ্যে লিখুন।" }, 400, headers);
        }

        const order = await env.DB.prepare(
          `SELECT id,status,cancellation_request_status
           FROM orders WHERE id=? AND user_id=?`
        ).bind(orderId, currentUser.id).first();

        if (!order) {
          return json({ error: "অর্ডারটি পাওয়া যায়নি।" }, 404, headers);
        }

        if (order.status === "cancelled") {
          return json({ error: "এই অর্ডার ইতিমধ্যে Cancelled।" }, 409, headers);
        }

        if (order.cancellation_request_status === "pending") {
          return json({
            error: "এই অর্ডারের একটি আবেদন ইতিমধ্যে অপেক্ষমাণ আছে।"
          }, 409, headers);
        }

        const pending = await env.DB.prepare(
          `SELECT id FROM cancellation_requests
           WHERE order_id=? AND status='pending' LIMIT 1`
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
             VALUES(?,?,?,?,'pending',?)`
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
                 cancellation_requested_at=?,
                 cancellation_reviewed_at=NULL,
                 cancellation_reason=''
             WHERE id=? AND user_id=? AND status!='cancelled'`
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

      // CUSTOMER ADDRESSES - LIST
      if (path === "/api/addresses" && request.method === "GET") {
        if (!customerOnly(currentUser)) {
          return json({ error: "Customer access required" }, 403, headers);
        }

        const r = await env.DB.prepare(
          `SELECT id,label,customer_name,phone,district,address,is_default,created_at
           FROM customer_addresses WHERE user_id=?
           ORDER BY is_default DESC,id DESC`
        ).bind(currentUser.id).all();

        return json(r.results, 200, headers);
      }

      // CUSTOMER ADDRESSES - CREATE
      if (path === "/api/addresses" && request.method === "POST") {
        if (!customerOnly(currentUser)) {
          return json({ error: "Customer access required" }, 403, headers);
        }

        const b = await body(request);
        const label = String(b.label || "Home").trim();
        const name = String(b.customerName || "").trim();
        const phone = String(b.phone || "").trim();
        const district = String(b.district || "").trim();
        const address = String(b.address || "").trim();
        const isDefault = b.isDefault ? 1 : 0;

        if (!name || !phone || !district || !address) {
          return json({ error: "নাম, ফোন, জেলা এবং ঠিকানা পূরণ করুন।" }, 400, headers);
        }

        const statements = [];
        if (isDefault) {
          statements.push(env.DB.prepare(
            "UPDATE customer_addresses SET is_default=0 WHERE user_id=?"
          ).bind(currentUser.id));
        }

        statements.push(env.DB.prepare(
          `INSERT INTO customer_addresses
           (user_id,label,customer_name,phone,district,address,is_default)
           VALUES(?,?,?,?,?,?,?)`
        ).bind(currentUser.id, label, name, phone, district, address, isDefault));

        const results = await env.DB.batch(statements);
        return json({
          ok: true,
          id: results[results.length - 1]?.meta?.last_row_id
        }, 201, headers);
      }

      // CUSTOMER ADDRESSES - EDIT / DELETE
      const addressMatch = path.match(/^\/api\/addresses\/(\d+)$/);

      if (addressMatch) {
        if (!customerOnly(currentUser)) {
          return json({ error: "Customer access required" }, 403, headers);
        }

        const id = Number(addressMatch[1]);
        const existing = await env.DB.prepare(
          "SELECT id FROM customer_addresses WHERE id=? AND user_id=?"
        ).bind(id, currentUser.id).first();

        if (!existing) return json({ error: "Address not found" }, 404, headers);

        if (request.method === "DELETE") {
          await env.DB.prepare(
            "DELETE FROM customer_addresses WHERE id=? AND user_id=?"
          ).bind(id, currentUser.id).run();
          return json({ ok: true }, 200, headers);
        }

        if (request.method === "PATCH") {
          const b = await body(request);
          const label = String(b.label || "Home").trim();
          const name = String(b.customerName || "").trim();
          const phone = String(b.phone || "").trim();
          const district = String(b.district || "").trim();
          const address = String(b.address || "").trim();
          const isDefault = b.isDefault ? 1 : 0;

          if (!name || !phone || !district || !address) {
            return json({ error: "নাম, ফোন, জেলা এবং ঠিকানা পূরণ করুন।" }, 400, headers);
          }

          const statements = [];
          if (isDefault) {
            statements.push(env.DB.prepare(
              "UPDATE customer_addresses SET is_default=0 WHERE user_id=?"
            ).bind(currentUser.id));
          }

          statements.push(env.DB.prepare(
            `UPDATE customer_addresses
             SET label=?,customer_name=?,phone=?,district=?,address=?,is_default=?
             WHERE id=? AND user_id=?`
          ).bind(label, name, phone, district, address, isDefault, id, currentUser.id));

          await env.DB.batch(statements);
          return json({ ok: true }, 200, headers);
        }
      }

      // WISHLIST - GET
      if (path === "/api/wishlist" && request.method === "GET") {
        if (!customerOnly(currentUser)) {
          return json({ error: "Customer access required" }, 403, headers);
        }

        const r = await env.DB.prepare(
          `SELECT p.*,c.name_en AS category_en,c.name_bn AS category_bn
           FROM wishlist w
           INNER JOIN products p ON p.id=w.product_id
           LEFT JOIN categories c ON c.id=p.category_id
           WHERE w.user_id=? AND p.active=1
           ORDER BY p.created_at DESC`
        ).bind(currentUser.id).all();

        return json(r.results, 200, headers);
      }

      // WISHLIST - ADD
      if (path === "/api/wishlist" && request.method === "POST") {
        if (!customerOnly(currentUser)) {
          return json({ error: "Customer access required" }, 403, headers);
        }

        const b = await body(request);
        const id = Number(b.productId);

        if (!Number.isSafeInteger(id) || id <= 0) {
          return json({ error: "Invalid product." }, 400, headers);
        }

        const product = await env.DB.prepare(
          "SELECT id FROM products WHERE id=? AND active=1"
        ).bind(id).first();

        if (!product) return json({ error: "Product not found." }, 404, headers);

        await env.DB.prepare(
          "INSERT OR IGNORE INTO wishlist (user_id,product_id) VALUES(?,?)"
        ).bind(currentUser.id, id).run();

        return json({ ok: true }, 201, headers);
      }

      // WISHLIST - REMOVE
      const wishlistMatch = path.match(/^\/api\/wishlist\/(\d+)$/);

      if (wishlistMatch && request.method === "DELETE") {
        if (!customerOnly(currentUser)) {
          return json({ error: "Customer access required" }, 403, headers);
        }

        await env.DB.prepare(
          "DELETE FROM wishlist WHERE user_id=? AND product_id=?"
        ).bind(currentUser.id, Number(wishlistMatch[1])).run();

        return json({ ok: true }, 200, headers);
      }

      // ADMIN ROUTES
      if (path.startsWith("/api/admin/")) {
        if (!currentUser || currentUser.role !== "admin") {
          return json({ error: "Admin access required" }, 403, headers);
        }

        // ADMIN CUSTOMER LIST
        if (path === "/api/admin/customers" && request.method === "GET") {
          const r = await env.DB.prepare(
            `SELECT u.id,u.name,u.email,u.phone,
                    COUNT(o.id) AS total_orders,
                    COALESCE(SUM(
                      CASE WHEN o.status!='cancelled' THEN o.total ELSE 0 END
                    ),0) AS total_spent
             FROM users u LEFT JOIN orders o ON o.user_id=u.id
             WHERE u.role='customer'
             GROUP BY u.id,u.name,u.email,u.phone
             ORDER BY u.id DESC LIMIT 500`
          ).all();

          return json({ ok: true, customers: r.results || [] }, 200, headers);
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

        // ADD PRODUCT
        if (path === "/api/admin/products" && request.method === "POST") {
          const b = await body(request);
          const nameEn = String(b.nameEn || "").trim();
          const nameBn = String(b.nameBn || "").trim();
          const price = Number(b.price);
          const stock = Number(b.stock);

          if (!nameEn || !nameBn || !Number.isFinite(price) || price < 0 ||
              !Number.isSafeInteger(stock) || stock < 0) {
            return json({ error: "Product name, valid price and stock required." }, 400, headers);
          }

          const imageCheck = validateProductImages(b.images);
          if (!imageCheck.ok) return json({ error: imageCheck.error }, 400, headers);

          const sizeCheck = validateProductOptions(b.sizes, "size");
          if (!sizeCheck.ok) return json({ error: sizeCheck.error }, 400, headers);

          const colorCheck = validateProductOptions(b.colors, "color");
          if (!colorCheck.ok) return json({ error: colorCheck.error }, 400, headers);

          let categoryId = null;
          if (b.categoryId !== "" && b.categoryId != null) {
            categoryId = Number(b.categoryId);
            if (!Number.isSafeInteger(categoryId) || categoryId <= 0) {
              return json({ error: "Invalid category." }, 400, headers);
            }
            const c = await env.DB.prepare(
              "SELECT id FROM categories WHERE id=?"
            ).bind(categoryId).first();
            if (!c) return json({ error: "Category not found." }, 404, headers);
          }

          const comparePrice =
            b.comparePrice === "" || b.comparePrice == null
              ? null : Number(b.comparePrice);

          if (comparePrice !== null &&
              (!Number.isFinite(comparePrice) || comparePrice < 0)) {
            return json({ error: "Invalid compare price." }, 400, headers);
          }

          const images = imageCheck.images;

          await env.DB.prepare(
            `INSERT INTO products
             (category_id,name_en,name_bn,description_en,description_bn,
              price,compare_price,image_url,images_json,stock,sizes_json,colors_json)
             VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`
          ).bind(
            categoryId, nameEn, nameBn,
            String(b.descriptionEn || ""),
            String(b.descriptionBn || ""),
            price, comparePrice, images[0], JSON.stringify(images),
            stock, JSON.stringify(sizeCheck.values),
            JSON.stringify(colorCheck.values)
          ).run();

          return json({
            ok: true,
            message: "Product created with gallery, sizes and colors."
          }, 201, headers);
        }

        // EDIT PRODUCT
        const editProductMatch = path.match(/^\/api\/admin\/products\/(\d+)$/);

        if (editProductMatch && request.method === "PATCH") {
          const id = Number(editProductMatch[1]);
          if (!Number.isSafeInteger(id) || id <= 0) {
            return json({ error: "Invalid product ID." }, 400, headers);
          }

          const existing = await env.DB.prepare(
            `SELECT id,image_url,images_json,sizes_json,colors_json
             FROM products WHERE id=?`
          ).bind(id).first();

          if (!existing) return json({ error: "Product not found." }, 404, headers);

          const b = await body(request);
          const nameEn = String(b.nameEn || "").trim();
          const nameBn = String(b.nameBn || "").trim();
          const descriptionEn = String(b.descriptionEn || "");
          const descriptionBn = String(b.descriptionBn || "");
          const price = Number(b.price);
          const stock = Number(b.stock);
          const comparePrice =
            b.comparePrice === "" || b.comparePrice == null
              ? null : Number(b.comparePrice);

          if (!nameEn || !nameBn || !Number.isFinite(price) || price < 0 ||
              !Number.isSafeInteger(stock) || stock < 0 ||
              (comparePrice !== null &&
               (!Number.isFinite(comparePrice) || comparePrice < 0))) {
            return json({ error: "সঠিক Product Name, Price এবং Stock দিন।" }, 400, headers);
          }

          let categoryId = null;
          if (b.categoryId !== "" && b.categoryId != null) {
            categoryId = Number(b.categoryId);
            if (!Number.isSafeInteger(categoryId) || categoryId <= 0) {
              return json({ error: "Invalid category." }, 400, headers);
            }
            const c = await env.DB.prepare(
              "SELECT id FROM categories WHERE id=?"
            ).bind(categoryId).first();
            if (!c) return json({ error: "Category not found." }, 404, headers);
          }

          let imageUrl = existing.image_url || "";
          let imagesJson = existing.images_json || null;

          if (Array.isArray(b.images)) {
            const check = validateProductImages(b.images);
            if (!check.ok) return json({ error: check.error }, 400, headers);
            imageUrl = check.images[0];
            imagesJson = JSON.stringify(check.images);
          } else if (typeof b.imageUrl === "string") {
            imageUrl = b.imageUrl.trim();
            if (imagesJson) {
              try {
                const old = JSON.parse(imagesJson);
                if (Array.isArray(old) && old.length) {
                  old[0] = imageUrl;
                  imagesJson = JSON.stringify(old);
                }
              } catch {
                imagesJson = null;
              }
            }
          }

          let sizes = parseProductOptions(existing.sizes_json);
          let colors = parseProductOptions(existing.colors_json);

          if (Object.prototype.hasOwnProperty.call(b, "sizes")) {
            const check = validateProductOptions(b.sizes, "size");
            if (!check.ok) return json({ error: check.error }, 400, headers);
            sizes = check.values;
          }

          if (Object.prototype.hasOwnProperty.call(b, "colors")) {
            const check = validateProductOptions(b.colors, "color");
            if (!check.ok) return json({ error: check.error }, 400, headers);
            colors = check.values;
          }

          await env.DB.prepare(
            `UPDATE products SET category_id=?,name_en=?,name_bn=?,
             description_en=?,description_bn=?,price=?,compare_price=?,
             image_url=?,images_json=?,stock=?,sizes_json=?,colors_json=?
             WHERE id=?`
          ).bind(
            categoryId, nameEn, nameBn, descriptionEn, descriptionBn,
            price, comparePrice, imageUrl, imagesJson, stock,
            JSON.stringify(sizes), JSON.stringify(colors), id
          ).run();

          return json({
            ok: true,
            message: "Product updated with gallery, sizes and colors.",
            productId: id
          }, 200, headers);
        }

        // SOFT DELETE PRODUCT
        if (editProductMatch && request.method === "DELETE") {
          const id = Number(editProductMatch[1]);
          const existing = await env.DB.prepare(
            "SELECT id,active FROM products WHERE id=?"
          ).bind(id).first();

          if (!existing) return json({ error: "Product not found." }, 404, headers);
          if (Number(existing.active) === 0) {
            return json({ error: "Product already deleted." }, 409, headers);
          }

          await env.DB.prepare(
            "UPDATE products SET active=0 WHERE id=?"
          ).bind(id).run();

          return json({
            ok: true,
            message: "Product deleted successfully.",
            productId: id
          }, 200, headers);
        }

        // ADMIN ORDERS LIST WITH ITEMS AND HISTORY
        if (path === "/api/admin/orders" && request.method === "GET") {
          const r = await env.DB.prepare(
            `SELECT id,order_code,user_id,customer_name,phone,address,district,
                    subtotal,delivery_fee,total,payment_method,status,created_at,
                    cancellation_request_status,cancellation_request_reason,
                    cancellation_request_other,cancellation_requested_at,
                    cancellation_reviewed_at,cancellation_reason
             FROM orders ORDER BY id DESC LIMIT 200`
          ).all();

          const orders = await attachOrderDetails(env, r.results || []);
          return json(orders, 200, headers);
        }

        // ADMIN CANCELLATION REQUEST LIST
        if (path === "/api/admin/cancellation-requests" &&
            request.method === "GET") {
          const r = await env.DB.prepare(
            `SELECT cr.id AS request_id,cr.order_id,cr.user_id,
                    cr.reason,cr.other_reason,cr.status AS request_status,
                    cr.admin_note,cr.created_at AS requested_at,
                    cr.reviewed_at,o.order_code,o.customer_name,o.phone,
                    o.total,o.status AS order_status,o.address,o.district
             FROM cancellation_requests cr
             INNER JOIN orders o ON o.id=cr.order_id
             ORDER BY cr.id DESC LIMIT 300`
          ).all();

          return json(r.results || [], 200, headers);
        }

        // ADMIN APPROVE / REJECT CANCELLATION REQUEST
        const reviewMatch = path.match(
          /^\/api\/admin\/cancellation-requests\/(\d+)$/
        );

        if (reviewMatch && request.method === "PATCH") {
          const requestId = Number(reviewMatch[1]);
          const b = await body(request);

          if (!Number.isSafeInteger(requestId) || requestId <= 0) {
            return json({ error: "Invalid request ID." }, 400, headers);
          }

          if (!["approved", "rejected"].includes(b.status)) {
            return json({
              error: "status must be approved or rejected."
            }, 400, headers);
          }

          const adminNote = String(b.adminNote || "").trim();
          if (adminNote.length > 500) {
            return json({ error: "Admin note must be within 500 characters." }, 400, headers);
          }

          const reqRow = await env.DB.prepare(
            `SELECT id,order_id,user_id,reason,other_reason,status
             FROM cancellation_requests WHERE id=?`
          ).bind(requestId).first();

          if (!reqRow) return json({ error: "Request not found." }, 404, headers);
          if (reqRow.status !== "pending") {
            return json({ error: "এই আবেদনটি আগে Review করা হয়েছে।" }, 409, headers);
          }

          const order = await env.DB.prepare(
            "SELECT id,status FROM orders WHERE id=?"
          ).bind(reqRow.order_id).first();

          if (!order) return json({ error: "Order not found." }, 404, headers);
          if (order.status === "cancelled") {
            return json({ error: "এই অর্ডার ইতিমধ্যে Cancelled।" }, 409, headers);
          }

          const now = new Date().toISOString();

          if (b.status === "rejected") {
            await env.DB.batch([
              env.DB.prepare(
                `UPDATE cancellation_requests
                 SET status='rejected',admin_note=?,reviewed_at=?
                 WHERE id=? AND status='pending'`
              ).bind(adminNote, now, requestId),

              env.DB.prepare(
                `UPDATE orders
                 SET cancellation_request_status='rejected',
                     cancellation_reviewed_at=?
                 WHERE id=? AND status!='cancelled'
                   AND EXISTS(
                     SELECT 1 FROM cancellation_requests
                     WHERE id=? AND status='rejected' AND reviewed_at=?
                   )`
              ).bind(now, reqRow.order_id, requestId, now)
            ]);

            return json({
              ok: true,
              message: "Cancellation request rejected."
            }, 200, headers);
          }

          // APPROVAL: update order only if request is still pending.
          const cancellationReason =
            reqRow.reason === "Other"
              ? reqRow.other_reason
              : reqRow.reason;

          const orderItems = await env.DB.prepare(
            `SELECT product_id,SUM(quantity) AS quantity
             FROM order_items WHERE order_id=?
             GROUP BY product_id`
          ).bind(reqRow.order_id).all();

          const statements = [
            env.DB.prepare(
              `UPDATE orders
               SET status='cancelled',
                   cancellation_request_status='approved',
                   cancellation_reviewed_at=?,
                   cancellation_reason=?
               WHERE id=? AND status!='cancelled'
                 AND cancellation_request_status='pending'
                 AND EXISTS(
                   SELECT 1 FROM cancellation_requests
                   WHERE id=? AND status='pending'
                 )`
            ).bind(now, cancellationReason, reqRow.order_id, requestId),

            env.DB.prepare(
              `UPDATE cancellation_requests
               SET status='approved',admin_note=?,reviewed_at=?
               WHERE id=? AND status='pending'
                 AND EXISTS(
                   SELECT 1 FROM orders
                   WHERE id=? AND status='cancelled'
                     AND cancellation_reviewed_at=?
                 )`
            ).bind(adminNote, now, requestId, reqRow.order_id, now),

            env.DB.prepare(
              `INSERT INTO order_status_history
               (order_id,old_status,new_status,changed_by,changed_by_role,note,created_at)
               SELECT id,?,'cancelled',?,'admin',?,?
               FROM orders
               WHERE id=? AND status='cancelled'
                 AND cancellation_reviewed_at=?`
            ).bind(
              order.status,
              currentUser.id,
              `Cancellation approved: ${cancellationReason}`,
              now,
              reqRow.order_id,
              now
            )
          ];

          for (const item of orderItems.results || []) {
            if (item.product_id && item.quantity > 0) {
              statements.push(env.DB.prepare(
                `UPDATE products SET stock=stock+?
                 WHERE id=?
                   AND EXISTS(
                     SELECT 1 FROM orders
                     WHERE id=? AND status='cancelled'
                       AND cancellation_reviewed_at=?
                   )
                   AND EXISTS(
                     SELECT 1 FROM cancellation_requests
                     WHERE id=? AND status='approved' AND reviewed_at=?
                   )`
              ).bind(
                item.quantity,
                item.product_id,
                reqRow.order_id,
                now,
                requestId,
                now
              ));
            }
          }

          await env.DB.batch(statements);

          return json({
            ok: true,
            message: "Cancellation approved. Order cancelled."
          }, 200, headers);
        }

        // ADMIN UPDATE ORDER STATUS
        const statusMatch = path.match(/^\/api\/admin\/orders\/(\d+)$/);

        if (statusMatch && request.method === "PATCH") {
          const orderId = Number(statusMatch[1]);
          const b = await body(request);

          if (!Number.isSafeInteger(orderId) || orderId <= 0) {
            return json({ error: "Invalid order ID." }, 400, headers);
          }

          const allowed = ["pending", "confirmed", "shipped", "delivered"];

          if (!allowed.includes(b.status)) {
            return json({
              error: "Invalid status. Cancellation must be approved from cancellation requests."
            }, 400, headers);
          }

          const existing = await env.DB.prepare(
            "SELECT id,status FROM orders WHERE id=?"
          ).bind(orderId).first();

          if (!existing) return json({ error: "Order not found." }, 404, headers);

          if (existing.status === "cancelled") {
            return json({
              error: "Cancelled order আর পরিবর্তন করা যাবে না।"
            }, 409, headers);
          }

          if (existing.status === b.status) {
            return json({ ok: true, message: "Status unchanged." }, 200, headers);
          }

          const now = new Date().toISOString();
          const note = String(b.note || "").trim().slice(0, 500);

          await env.DB.batch([
            env.DB.prepare(
              `UPDATE orders SET status=?
               WHERE id=? AND status=? AND status!='cancelled'`
            ).bind(b.status, orderId, existing.status),

            env.DB.prepare(
              `INSERT INTO order_status_history
               (order_id,old_status,new_status,changed_by,changed_by_role,note,created_at)
               SELECT id,?,?,?,'admin',?,?
               FROM orders
               WHERE id=? AND status=? AND status!='cancelled'`
            ).bind(
              existing.status,
              b.status,
              currentUser.id,
              note || "Order status updated",
              now,
              orderId,
              b.status
            )
          ]);

          return json({ ok: true, message: "Order status updated." }, 200, headers);
        }
      }

      return json({ error: "Not found" }, 404, headers);

    } catch (e) {
      console.error("NOORAA API ERROR:", e);
      const message = String(e?.message || e || "Unknown error");

      return json({
        error: env.DEBUG_ERRORS === "true"
          ? "DEBUG ERROR: " + message
          : "Server error"
      }, 500, headers);
    }
  }
};
