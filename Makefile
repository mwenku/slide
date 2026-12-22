.PHONY: test

test:
	AWS_PROFILE=cc-dev PREFIX=mwelwa npm run test:integration
