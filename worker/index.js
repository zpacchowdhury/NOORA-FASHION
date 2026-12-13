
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

// PASSWORD HASH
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

// JWT SIGN
async function sign(payload, secret) {
  const header = b64(
    enc.encode(JSON.stringify({
      alg: "HS256",
      typ: "JWT"
    }))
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

// JWT VERIFY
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

    if (!data.exp || data.exp < Date.now() / 1000) {
      return null;
    }

    return data;
  } catch {
    return null;
  }
}

// CORS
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

export default {
  async fetch(request, env) {
    const headers = cors(request, env);

    if (request.method === "OPTIONS") {
      return new Response(null, {
        status: 204,
        headers
      });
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
      if (
        path === "/api/setup-admin" &&
        request.method === "POST"
      ) {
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

        const salt = crypto.getRandomValues(
          new Uint8Array(16)
        );

        const digest = await hashPassword(
          b.password,
          salt
        );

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
      if (
        path === "/api/register" &&
        request.method === "POST"
      ) {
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

        const salt = crypto.getRandomValues(
          new Uint8Array(16)
        );

        const digest = await hashPassword(
          b.password,
          salt
        );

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
          if (
            String(e.message || e).toLowerCase().includes("unique")
          ) {
            return json({
              error: "এই ইমেইল দিয়ে অ্যাকাউন্ট আছে।"
            }, 409, headers);
          }

          throw e;
        }
      }

      // LOGIN
      if (
        path === "/api/login" &&
        request.method === "POST"
      ) {
        const b = await body(request);

        if (!env.JWT_SECRET) {
          return json({
            error: "JWT_SECRET is missing."
          }, 500, headers);
        }

        requireDB(env);

        const user = await env.DB.prepare(
          `SELECT id,name,email,password_hash,password_salt,role
          FROM users WHERE email=? COLLATE NOCASE`
        ).bind(
          (b.email || "").trim()
        ).first();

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
          name: user.name,
          email: user.email,
          role: user.role,
          exp: Math.floor(Date.now() / 1000) + 86400
        }, env.JWT_SECRET);

        return json({
          token,
          user: {
            id: user.id,
            name: user.name,
            email: user.email,
            role: user.role
          }
        }, 200, headers);
      }

      // PUBLIC CATEGORIES
      if (
        path === "/api/categories" &&
        request.method === "GET"
      ) {
        requireDB(env);

        const result = await env.DB.prepare(
          "SELECT id,name_en,name_bn,slug FROM categories ORDER BY name_en"
        ).all();

        return json(result.results, 200, headers);
      }

      // PUBLIC PRODUCTS
      if (
        path === "/api/products" &&
        request.method === "GET"
      ) {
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

        const result = await env.DB.prepare(sql)
          .bind(...args)
          .all();

        return json(result.results, 200, headers);
      }

      // AUTHENTICATION
      const user = await auth(request, env);

      // CURRENT USER
      if (
        path === "/api/me" &&
        request.method === "GET"
      ) {
        if (!user) {
          return json({
            error: "Login required"
          }, 401, headers);
        }

        return json({ user }, 200, headers);
      }

      // CREATE ORDER
      if (
        path === "/api/orders" &&
        request.method === "POST"
      ) {
        if (!user) {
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

        if (
          !["COD", "bKash", "Nagad"].includes(b.paymentMethod)
        ) {
          return json({
            error: "Payment method invalid"
          }, 400, headers);
        }

        requireDB(env);

        const quantities = new Map();

        for (const item of b.items) {
          const id = Number(item.productId);
          const qty = Number(item.quantity);

          if (
            !Number.isSafeInteger(id) ||
            id <= 0 ||
            !Number.isFinite(qty) ||
            qty <= 0
          ) {
            return json({
              error: "Invalid cart."
            }, 400, headers);
          }

          quantities.set(
            id,
            (quantities.get(id) || 0) +
            Math.min(20, Math.floor(qty))
          );
        }

        const ids = [...quantities.keys()];
        const placeholders = ids.map(() => "?").join(",");

        const rows = await env.DB.prepare(
          `SELECT id,name_en,price,stock
          FROM products
          WHERE active=1 AND id IN (${placeholders})`
        ).bind(...ids).all();

        const productMap = new Map(
          rows.results.map(p => [p.id, p])
        );

        let subtotal = 0;
        const normalized = [];

        for (const [id, qty] of quantities) {
          const p = productMap.get(id);

          if (!p || p.stock < qty) {
            return json({
              error: "একটি পণ্যের স্টক পর্যাপ্ত নেই।"
            }, 409, headers);
          }

          subtotal += p.price * qty;
          normalized.push({ p, qty });
        }

        const delivery = Number(
          env.DEFAULT_DELIVERY_FEE || 80
        );

        const total = subtotal + delivery;
        const code = slugCode();

        const result = await env.DB.prepare(
          `INSERT INTO orders
          (user_id,order_code,customer_name,phone,address,
          district,payment_method,subtotal,delivery_fee,total)
          VALUES(?,?,?,?,?,?,?,?,?,?)`
        ).bind(
          user.sub,
          code,
          b.customerName.trim(),
          b.phone.trim(),
          b.address.trim(),
          b.district.trim(),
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
              (order_id,product_id,product_name,unit_price,quantity)
              VALUES(?,?,?,?,?)`
            ).bind(
              orderId,
              item.p.id,
              item.p.name_en,
              item.p.price,
              item.qty
            )
          );

          statements.push(
            env.DB.prepare(
              "UPDATE products SET stock=stock-? WHERE id=? AND stock>=?"
            ).bind(
              item.qty,
              item.p.id,
              item.qty
            )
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

      // CUSTOMER ORDERS
      if (
        path === "/api/my-orders" &&
        request.method === "GET"
      ) {
        if (!user) {
          return json({
            error: "Login required"
          }, 401, headers);
        }

        requireDB(env);

        const result = await env.DB.prepare(
          `SELECT id,order_code,status,total,
          payment_method,created_at
          FROM orders
          WHERE user_id=?
          ORDER BY id DESC`
        ).bind(user.sub).all();

        return json(result.results, 200, headers);
      }

      // ADMIN ROUTES
      if (path.startsWith("/api/admin/")) {
        if (!user || user.role !== "admin") {
          return json({
            error: "Admin access required"
          }, 403, headers);
        }

        requireDB(env);

        // ADMIN SUMMARY
        if (
          path === "/api/admin/summary" &&
          request.method === "GET"
        ) {
          const [orders, customers, products, sales] =
            await Promise.all([
              env.DB.prepare(
                "SELECT COUNT(*) AS n FROM orders"
              ).first(),

              env.DB.prepare(
                "SELECT COUNT(*) AS n FROM users WHERE role='customer'"
              ).first(),

              env.DB.prepare(
                "SELECT COUNT(*) AS n FROM products"
              ).first(),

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
        if (
          path === "/api/admin/products" &&
          request.method === "POST"
        ) {
          const b = await body(request);

          if (
            !b.nameEn ||
            !b.nameBn ||
            !Number.isFinite(Number(b.price)) ||
            Number(b.price) < 0
          ) {
            return json({
              error: "Product name and valid price required"
            }, 400, headers);
          }

          await env.DB.prepare(
            `INSERT INTO products
            (category_id,name_en,name_bn,description_en,
            description_bn,price,compare_price,image_url,stock)
            VALUES(?,?,?,?,?,?,?,?,?)`
          ).bind(
            b.categoryId || null,
            b.nameEn,
            b.nameBn,
            b.descriptionEn || "",
            b.descriptionBn || "",
            Number(b.price),
            b.comparePrice || null,
            b.imageUrl || "",
            Math.max(0, Number(b.stock) || 0)
          ).run();

          return json({
            ok: true,
            message: "Product created."
          }, 201, headers);
        }

        // ADMIN ORDERS WITH PRODUCT DETAILS
        if (
          path === "/api/admin/orders" &&
          request.method === "GET"
        ) {
          const result = await env.DB.prepare(
            `SELECT
              id,
              order_code,
              customer_name,
              phone,
              address,
              district,
              payment_method,
              subtotal,
              delivery_fee,
              total,
              status,
              created_at
            FROM orders
            ORDER BY id DESC
            LIMIT 200`
          ).all();

          const orders = result.results;

          if (orders.length === 0) {
            return json([], 200, headers);
          }

          const ids = orders.map(order => order.id);
          const placeholders = ids.map(() => "?").join(",");

          const itemResult = await env.DB.prepare(
            `SELECT
              order_id,
              product_id,
              product_name,
              unit_price,
              quantity,
              (unit_price * quantity) AS subtotal
            FROM order_items
            WHERE order_id IN (${placeholders})
            ORDER BY order_id DESC`
          ).bind(...ids).all();

          const itemsByOrder = new Map();

          for (const item of itemResult.results) {
            if (!itemsByOrder.has(item.order_id)) {
              itemsByOrder.set(item.order_id, []);
            }

            itemsByOrder.get(item.order_id).push({
              product_id: item.product_id,
              product_name: item.product_name,
              unit_price: item.unit_price,
              quantity: item.quantity,
              subtotal: item.subtotal
            });
          }

          const detailedOrders = orders.map(order => ({
            id: order.id,
            order_code: order.order_code,
            customer_name: order.customer_name,
            phone: order.phone,
            address: order.address,
            district: order.district,
            payment_method: order.payment_method,
            subtotal: order.subtotal,
            delivery_fee: order.delivery_fee,
            total: order.total,
            status: order.status,
            created_at: order.created_at,
            items: itemsByOrder.get(order.id) || []
          }));

          return json(detailedOrders, 200, headers);
        }

        // UPDATE ORDER STATUS
        const statusMatch = path.match(
          /^\/api\/admin\/orders\/(\d+)$/
        );

        if (
          statusMatch &&
          request.method === "PATCH"
        ) {
          const b = await body(request);

          if (
            ![
              "pending",
              "confirmed",
              "shipped",
              "delivered",
              "cancelled"
            ].includes(b.status)
          ) {
            return json({
              error: "Invalid status"
            }, 400, headers);
          }

          const result = await env.DB.prepare(
            "UPDATE orders SET status=? WHERE id=?"
          ).bind(
            b.status,
   
