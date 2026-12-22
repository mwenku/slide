NPM_CMD ?= test:int

.PHONY: test

test:
	npm run $(NPM_CMD)
