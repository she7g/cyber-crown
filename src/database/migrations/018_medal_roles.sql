-- The Discord roles a medal gives to whoever receives it (and takes back when the medal is taken back).
CREATE TABLE medal_roles (
  medal_id UUID NOT NULL REFERENCES medals(id) ON DELETE CASCADE,
  role_id TEXT NOT NULL,
  PRIMARY KEY (medal_id, role_id)
);
