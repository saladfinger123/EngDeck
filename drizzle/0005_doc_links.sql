CREATE TABLE IF NOT EXISTS "doc_links" (
	"from_doc_id" integer NOT NULL REFERENCES "docs"("id") ON DELETE cascade,
	"to_doc_id" integer NOT NULL REFERENCES "docs"("id") ON DELETE cascade,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "doc_links_from_doc_id_to_doc_id_pk" PRIMARY KEY("from_doc_id","to_doc_id")
);
CREATE INDEX IF NOT EXISTS "doc_links_to_idx" ON "doc_links" USING btree ("to_doc_id");
