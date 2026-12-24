# Repository review command. Offline checks only: no secrets, no network, no
# database. Run `make review` before committing.
.PHONY: review writer-review

review: writer-review

writer-review:
	node --check deploy/writer/adi-writer.mjs
	node --check deploy/writer/writer-gates.mjs
	node --check deploy/writer/writer-changes.mjs
	node --check deploy/writer/writer-outcome.mjs
	node --test deploy/writer/writer.test.mjs
