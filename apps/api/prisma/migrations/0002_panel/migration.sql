-- CreateTable
CREATE TABLE "panel_items" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "owner_id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "target" TEXT NOT NULL,
    "placement" TEXT NOT NULL DEFAULT 'menu',
    "sort" INTEGER NOT NULL DEFAULT 0,
    "icon_id" TEXT,
    "icon_mode" TEXT NOT NULL DEFAULT 'auto',
    "hidden" BOOLEAN NOT NULL DEFAULT false,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL,
    CONSTRAINT "panel_items_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "users" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "panel_items_icon_id_fkey" FOREIGN KEY ("icon_id") REFERENCES "panel_icon_assets" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "panel_icon_assets" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "owner_id" TEXT NOT NULL,
    "mime_type" TEXT NOT NULL,
    "stored_name" TEXT NOT NULL,
    "width" INTEGER NOT NULL,
    "height" INTEGER NOT NULL,
    "source_url" TEXT,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "panel_icon_assets_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "users" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "panel_layouts" (
    "owner_id" TEXT NOT NULL PRIMARY KEY,
    "view" TEXT NOT NULL DEFAULT 'desktop',
    "columns" INTEGER,
    "updated_at" DATETIME NOT NULL,
    CONSTRAINT "panel_layouts_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "users" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "panel_items_owner_id_placement_sort_idx" ON "panel_items"("owner_id", "placement", "sort");
