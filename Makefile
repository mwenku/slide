NPM_CMD ?= test:int

.PHONY: test db-tunnel

test:
	npm run $(NPM_CMD)

db-tunnel:
	railway connect Postgres-PR2U --tunnel-only --port 5433
