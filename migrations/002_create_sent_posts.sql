CREATE TABLE sent_posts (
  id INTEGER PRIMARY KEY,
  link TEXT NOT NULL,
  sent_to_owner INTEGER DEFAULT 0
);
