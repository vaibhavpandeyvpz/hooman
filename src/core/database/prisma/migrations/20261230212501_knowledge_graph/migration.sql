-- CreateTable
CREATE TABLE "KnowledgeEntity" (
    "projectId" TEXT NOT NULL,
    "id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,

    PRIMARY KEY ("projectId", "id")
);

-- CreateTable
CREATE TABLE "KnowledgeSource" (
    "projectId" TEXT NOT NULL,
    "id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "locator" TEXT NOT NULL,
    "revision" TEXT NOT NULL,
    "reportedAt" DATETIME,
    "recordedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,

    PRIMARY KEY ("projectId", "id")
);

-- CreateTable
CREATE TABLE "KnowledgeFact" (
    "projectId" TEXT NOT NULL,
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "subjectId" TEXT NOT NULL,
    "predicate" TEXT NOT NULL,
    "objectId" TEXT,
    "value" TEXT,
    "status" TEXT NOT NULL DEFAULT 'candidate',
    "validFrom" DATETIME,
    "validUntil" DATETIME,
    "recordedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "invalidatedAt" DATETIME,
    "supersedesId" TEXT,
    CHECK (("objectId" IS NULL) <> ("value" IS NULL)),
    CHECK ("validUntil" IS NULL OR "validFrom" IS NULL OR "validUntil" > "validFrom"),

    PRIMARY KEY ("projectId", "id"),
    CONSTRAINT "KnowledgeFact_projectId_subjectId_fkey" FOREIGN KEY ("projectId", "subjectId") REFERENCES "KnowledgeEntity" ("projectId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT "KnowledgeFact_projectId_objectId_fkey" FOREIGN KEY ("projectId", "objectId") REFERENCES "KnowledgeEntity" ("projectId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT "KnowledgeFact_projectId_supersedesId_fkey" FOREIGN KEY ("projectId", "supersedesId") REFERENCES "KnowledgeFact" ("projectId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT
);

-- CreateTable
CREATE TABLE "KnowledgeEvidence" (
    "projectId" TEXT NOT NULL,
    "factId" TEXT NOT NULL,
    "sourceId" TEXT NOT NULL,
    "anchor" TEXT NOT NULL DEFAULT '',
    "recordedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,

    PRIMARY KEY ("projectId", "factId", "sourceId", "anchor"),
    CONSTRAINT "KnowledgeEvidence_projectId_factId_fkey" FOREIGN KEY ("projectId", "factId") REFERENCES "KnowledgeFact" ("projectId", "id") ON DELETE CASCADE ON UPDATE RESTRICT,
    CONSTRAINT "KnowledgeEvidence_projectId_sourceId_fkey" FOREIGN KEY ("projectId", "sourceId") REFERENCES "KnowledgeSource" ("projectId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT
);

-- CreateTable
CREATE TABLE "KnowledgeAlias" (
    "projectId" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "name" TEXT NOT NULL,

    PRIMARY KEY ("projectId", "entityId", "name"),
    CONSTRAINT "KnowledgeAlias_projectId_entityId_fkey" FOREIGN KEY ("projectId", "entityId") REFERENCES "KnowledgeEntity" ("projectId", "id") ON DELETE CASCADE ON UPDATE RESTRICT
);

-- CreateTable
CREATE TABLE "KnowledgeEvent" (
    "projectId" TEXT NOT NULL,
    "id" TEXT NOT NULL,
    "factId" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "recordedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,

    PRIMARY KEY ("projectId", "id"),
    CONSTRAINT "KnowledgeEvent_projectId_factId_fkey" FOREIGN KEY ("projectId", "factId") REFERENCES "KnowledgeFact" ("projectId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT
);

-- CreateIndex
CREATE UNIQUE INDEX "KnowledgeEntity_projectId_kind_key_key" ON "KnowledgeEntity"("projectId", "kind", "key");

-- CreateIndex
CREATE UNIQUE INDEX "KnowledgeSource_projectId_kind_locator_revision_key" ON "KnowledgeSource"("projectId", "kind", "locator", "revision");

-- CreateIndex
CREATE INDEX "KnowledgeFact_projectId_subjectId_predicate_recordedAt_idx" ON "KnowledgeFact"("projectId", "subjectId", "predicate", "recordedAt");

-- CreateIndex
CREATE INDEX "KnowledgeFact_projectId_objectId_predicate_idx" ON "KnowledgeFact"("projectId", "objectId", "predicate");

-- CreateIndex
CREATE INDEX "KnowledgeFact_projectId_supersedesId_idx" ON "KnowledgeFact"("projectId", "supersedesId");

-- CreateIndex
CREATE UNIQUE INDEX "KnowledgeFact_projectId_key_key" ON "KnowledgeFact"("projectId", "key");

-- CreateIndex
CREATE INDEX "KnowledgeEvidence_projectId_sourceId_idx" ON "KnowledgeEvidence"("projectId", "sourceId");

-- CreateIndex
CREATE INDEX "KnowledgeAlias_projectId_name_idx" ON "KnowledgeAlias"("projectId", "name");

-- CreateIndex
CREATE INDEX "KnowledgeEvent_projectId_factId_recordedAt_idx" ON "KnowledgeEvent"("projectId", "factId", "recordedAt");
-- Assertions are immutable; lifecycle updates change status, not the indexed text.
CREATE VIRTUAL TABLE KnowledgeSearch USING fts5(projectId UNINDEXED, factId UNINDEXED, subject, predicate, target);
CREATE TRIGGER knowledge_search_insert AFTER INSERT ON KnowledgeFact BEGIN
  INSERT INTO KnowledgeSearch(projectId, factId, subject, predicate, target)
  VALUES (new.projectId, new.id, (SELECT name FROM KnowledgeEntity WHERE projectId=new.projectId AND id=new.subjectId), new.predicate,
    coalesce(new.value, (SELECT name FROM KnowledgeEntity WHERE projectId=new.projectId AND id=new.objectId)));
END;
CREATE TRIGGER knowledge_search_delete AFTER DELETE ON KnowledgeFact BEGIN
  DELETE FROM KnowledgeSearch WHERE projectId=old.projectId AND factId=old.id;
END;
