-- 018_seed_super_admin_978787878.sql
-- Seed SUPER_ADMIN account for phone 978787878 (password: 090909, promo_code: 5934)
INSERT INTO users (phone, password_hash, role, balance, promo_code, is_active, created_at, updated_at)
VALUES (
  '978787878',
  '$2a$10$JgL/udpDYPOszgwHXFY3qO3gJlZSa1KU74fTQqcLAl0MorwMNpvOG',
  'SUPER_ADMIN',
  0.00,
  '5934',
  true,
  NOW(),
  NOW()
)
ON CONFLICT (phone) DO UPDATE SET
  password_hash = EXCLUDED.password_hash,
  role = EXCLUDED.role,
  promo_code = CASE
    WHEN users.role::text = 'SUPER_ADMIN' AND COALESCE(users.promo_code, '') != '' THEN users.promo_code
    ELSE EXCLUDED.promo_code
  END,
  is_active = true,
  updated_at = NOW();
