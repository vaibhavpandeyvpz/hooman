-- CreateTable
CREATE TABLE "Password" (
    "name" TEXT NOT NULL PRIMARY KEY,
    "ciphertext" BLOB NOT NULL,
    "username" TEXT,
    "app" TEXT
);
