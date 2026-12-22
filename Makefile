.PHONY: check full

# The stages of the CI quality job, in its order: the last two read the build.
check:
	npx biome ci
	npm run check:invariants
	npm run check:surface
	npm run check:version
	npm test
	npm run build
	npm run check:dist
	npm run check:syntax

full: check
	npm run test:e2e
