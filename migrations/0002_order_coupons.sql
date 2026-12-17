-- NOORAA: persist coupon details on each order.
-- Run once in the production D1 database before using coupon codes at checkout.
ALTER TABLE orders ADD COLUMN coupon_code TEXT;
ALTER TABLE orders ADD COLUMN discount_amount REAL NOT NULL DEFAULT 0;
