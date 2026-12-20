-- Generated SQL INSERT commands for 2 Admin + 2 Moderator test accounts
-- All passwords are hashed with Argon2id (NEVER stored in plaintext).
-- Plaintext test credentials are documented in events-backend/README.md ONLY.

INSERT INTO staff_users (id, full_name, email, password_hash, role, is_active)
VALUES ('0730ad17-8ee8-46e0-946e-c369e1965bbf', 'Admin One', 'admin1@visioncse.in', '$argon2id$v=19$m=65536,t=2,p=2$Rygo5jY1rpFhck6787tklg$B1xohc1s0ivOD4yzjCkM3SYzo5Z4gkeEsmYVsXP/F+E', 'admin', TRUE)
ON CONFLICT (email) DO NOTHING;

INSERT INTO staff_users (id, full_name, email, password_hash, role, is_active)
VALUES ('9efa56b9-aabd-4dc1-8df5-fbcdd5bcf134', 'Admin Two', 'admin2@visioncse.in', '$argon2id$v=19$m=65536,t=2,p=2$dzlct/mKgkB56wm0P9y1Xg$H2EtbFMT8Z/8cZHNKPcW/2/LtBflGixr2OOsPAWYsYY', 'admin', TRUE)
ON CONFLICT (email) DO NOTHING;

INSERT INTO staff_users (id, full_name, email, password_hash, role, is_active)
VALUES ('99f0790c-9836-4934-9869-7a0b746baa93', 'Moderator One', 'mod1@visioncse.in', '$argon2id$v=19$m=65536,t=2,p=2$Ge+5TIT2mF+b5YSbgi3RDA$N99qiNAH8vErTDxDiZnLuSvN7U5fprZ0T+CJqM27x5M', 'moderator', TRUE)
ON CONFLICT (email) DO NOTHING;

INSERT INTO staff_users (id, full_name, email, password_hash, role, is_active)
VALUES ('d48d823c-0d43-4b59-958c-51be0ed02276', 'Moderator Two', 'mod2@visioncse.in', '$argon2id$v=19$m=65536,t=2,p=2$gALcLb2WPFdFPwG7AICEtQ$2jcSeEGuIF/jvGPsIkmtlE18ncNd3Viyp9jBmvhTx/Q', 'moderator', TRUE)
ON CONFLICT (email) DO NOTHING;
